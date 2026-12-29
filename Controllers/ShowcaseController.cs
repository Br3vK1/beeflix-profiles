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
            bio=s.Bio,backdropIndex=s.BackdropIndex,accent=s.Accent,focus=s.Focus,pins=s.Pins,layout=s.Layout,
            banner=titles.ContainsKey(s.Banner)?s.Banner.ToString("N"):"",
            favorites=s.Favorites.Where(titles.ContainsKey).Select(i=>i.ToString("N")).ToArray(),
            titles=titles.ToDictionary(p=>p.Key.ToString("N"),p=>p.Value)
        });
    }

    [HttpPost("showcase")]
    public IActionResult WriteShowcase([FromBody] Showcase s)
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
        s.Owner=id;
        s.Bio=s.Bio.Trim();
        var visible=ShowcaseMedia(id,s);
        if(s.Favorites.Append(s.Banner).Any(i=>i!=Guid.Empty && !visible.ContainsKey(i))) return BadRequest();
        lock(AchievementService.ConfigurationLock) {
            var cfg=plugin.Configuration;
            if(s.Pins.Any(pin=>!cfg.AchievementUnlocks.Any(a=>a.UserId==id.ToString("N") && a.AchievementId==pin))) return BadRequest();
            cfg.Showcases=cfg.Showcases.Where(x=>x.Owner!=id).Append(s).ToList();
            plugin.UpdateConfiguration(cfg);
        }
        return Ok(new {saved=true});
    }
}
