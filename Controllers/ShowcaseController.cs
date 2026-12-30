using BeeFlix.Profiles.Services;
using Jellyfin.Data.Enums;
using MediaBrowser.Controller.Entities;
using Microsoft.AspNetCore.Mvc;
using System.Text.RegularExpressions;

namespace BeeFlix.Profiles.Controllers;

public sealed partial class ProfilesController
{
    private Dictionary<Guid,string> ShowcaseMedia(Guid userId,Showcase settings)
    {
        var ids=settings.Favorites.Append(settings.Banner).Where(id=>id!=Guid.Empty).Distinct().ToArray();
        var user=_users.GetUserById(userId);
        if(ids.Length==0 || user is null) return new();
        var query=new InternalItemsQuery(user) {
            ItemIds=ids, IncludeItemTypes=[BaseItemKind.Movie,BaseItemKind.Series],
            Recursive=true, EnableTotalRecordCount=false, IsVirtualItem=false
        };
        return _libraryManager.GetItemsResult(query).Items
            .Where(i=>ids.Contains(i.Id) && i.IsVisible(user) && !AchievementService.IsPreroll(i))
            .DistinctBy(i=>i.Id).ToDictionary(i=>i.Id,i=>i.Name??"Untitled");
    }

    private async Task<string[]> BannerImages(Guid viewerId,Guid itemId)
    {
        var user=_users.GetUserById(viewerId);
        if(user is null || itemId==Guid.Empty)return [];
        var item=_libraryManager.GetItemsResult(new InternalItemsQuery(user){
            ItemIds=[itemId], IncludeItemTypes=[BaseItemKind.Movie,BaseItemKind.Series],
            Recursive=true,EnableTotalRecordCount=false,IsVirtualItem=false
        }).Items.FirstOrDefault(i=>i.Id==itemId && i.IsVisible(user) && !AchievementService.IsPreroll(i));
        if(item?.ProviderIds==null || !item.ProviderIds.TryGetValue("Tmdb",out var value)
            || !int.TryParse(value,out var number)||number<=0)return [];
        var kind=item is MediaBrowser.Controller.Entities.TV.Series?"tv":"movie";
        return await ReviewMetadata.Backdrops(kind,number,HttpContext.RequestAborted);
    }

    [HttpGet("backdrops/{itemId:guid}")]
    public async Task<IActionResult> GetBannerImages(Guid itemId)
    {
        SetNoCacheHeaders();
        var id=GetViewerId();
        if(id==Guid.Empty)return Unauthorized();
        if(Plugin.Instance?.Configuration.Enabled!=true)return NotFound();
        try {
            var paths=await BannerImages(id,itemId);
            return Ok(new {paths,configured=ReviewMetadata.Configured});
        } catch(Exception) { return StatusCode(503); }
    }
    [HttpGet("users/{userId}/showcase")]
    public IActionResult ReadShowcase(string userId)
    {
        SetNoCacheHeaders();
        var viewerId=GetViewerId();
        var viewer=_users.GetUserById(viewerId);
        if(viewer is null) return Unauthorized();
        if(!Guid.TryParse(userId,out var id) || Plugin.Instance?.Configuration.Enabled!=true) return NotFound();
        var owner=_users.GetUserById(id);
        if(owner is null || (viewerId!=id && IsHiddenOrDisabled(owner) && !SafelyHasPermission(viewer,"IsAdministrator"))) return NotFound();
        Showcase s;
        lock(AchievementService.ConfigurationLock)
            s=Plugin.Instance.Configuration.Showcases.FirstOrDefault(x=>x.Owner==id) ?? new Showcase { Layout=["favorites","taste","awards"] };
        var titles=ShowcaseMedia(viewerId,s);
        return Ok(new {
            bannerPath=titles.ContainsKey(s.Banner)?s.BannerPath:"",focusY=s.FocusY,bio=s.Bio,backdropIndex=s.BackdropIndex,accent=s.Accent,focus=s.Focus,pins=s.Pins,layout=s.Layout,
            banner=titles.ContainsKey(s.Banner)?s.Banner.ToString("N"):"",
            favorites=s.Favorites.Where(titles.ContainsKey).Select(i=>i.ToString("N")).ToArray(),
            titles=titles.ToDictionary(p=>p.Key.ToString("N"),p=>p.Value)
        });
    }

    [HttpPost("showcase")]
    public async Task<IActionResult> WriteShowcase([FromBody] Showcase s)
    {
        var plugin=Plugin.Instance;
        var id=GetViewerId();
        if(id==Guid.Empty || _users.GetUserById(id) is null) return Unauthorized();
        if(plugin is null || !plugin.Configuration.Enabled) return NotFound();
        if(s.Bio is null || s.Bio.Length>160 || !Regex.IsMatch(s.Accent??"", @"\A#[a-fA-F0-9]{6}\z")
            || s.BackdropIndex is <0 or >999 || s.Focus is <0 or >100 || s.Favorites is null || s.Favorites.Count>5 || s.Favorites.Contains(Guid.Empty)
            || s.Favorites.Distinct().Count()!=s.Favorites.Count || s.Pins is null || s.Pins.Count>3
            || s.Pins.Distinct().Count()!=s.Pins.Count || s.Layout is null || s.Layout.Count>3
            || s.Layout.Distinct().Count()!=s.Layout.Count || s.Layout.Any(k=>k is not ("favorites" or "taste" or "awards"))) return BadRequest();
        if(s.FocusY is <0 or >100 || s.BannerPath is null || s.BannerPath.Length>110)return BadRequest();
        if(s.Banner==Guid.Empty)s.BannerPath="";
        s.Owner=id;
        s.Bio=s.Bio.Trim();
        var visible=ShowcaseMedia(id,s);
        if(s.Favorites.Append(s.Banner).Any(i=>i!=Guid.Empty && !visible.ContainsKey(i))) return BadRequest();
        if(s.BannerPath.Length>0){
            bool unchanged;
            lock(AchievementService.ConfigurationLock)
                unchanged=plugin.Configuration.Showcases.Any(old=>old.Owner==id && old.Banner==s.Banner && old.BannerPath==s.BannerPath);
            if(!unchanged){
                try {
                    if(!(await BannerImages(id,s.Banner)).Contains(s.BannerPath))return BadRequest();
                } catch(Exception){return StatusCode(503);}
            }
        }
        lock(AchievementService.ConfigurationLock) {
            var cfg=plugin.Configuration;
            if(s.Pins.Any(pin=>!cfg.AchievementUnlocks.Any(a=>a.UserId==id.ToString("N") && a.AchievementId==pin))) return BadRequest();
            cfg.Showcases=cfg.Showcases.Where(x=>x.Owner!=id).Append(s).ToList();
            plugin.UpdateConfiguration(cfg);
        }
        return Ok(new {saved=true});
    }
}
