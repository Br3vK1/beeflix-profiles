using System.Collections;
using BeeFlix.Profiles.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace BeeFlix.Profiles.Controllers;

public sealed partial class ProfilesController
{
    private int? WrittenReviews(Guid userId)
    {
        try {
            var store=FindReviewStore();
            if (store?.GetType().GetProperty("Reviews")?.GetValue(store) is not IEnumerable entries) return null;
            var titles=new HashSet<(bool,int)>();
            foreach (var entry in entries) {
                var value=entry?.GetType().GetProperty("Value")?.GetValue(entry);
                if (value is null || !Guid.TryParse(ReadString(value,"UserId"),out var author) || author!=userId
                    || string.IsNullOrWhiteSpace(ReadString(value,"Content"))
                    || !int.TryParse(ReadString(value,"TmdbId"),out var id) || id<=0) continue;
                titles.Add((IsShowType(ReadString(value,"MediaType")),id));
            }
            return titles.Count;
        } catch (Exception) { return null; }
    }

    public sealed class AdminRequest
    {
        public int Revision {get;set;}
        public Milestone[] Items {get;set;} = [];
        public string? Credential {get;set;}
        public string MemberName {get;set;} = "";
        public string MemberColor {get;set;} = "";
        public bool Clear {get;set;}
    }

    private IActionResult Snapshot()
    {
        SetNoCacheHeaders();
        return Ok(new { revision=Plugin.Instance!.Configuration.CatalogRevision,
            memberName=Plugin.Instance.Configuration.MemberName, memberColor=Plugin.Instance.Configuration.MemberColor,
            configured=ReviewMetadata.Configured, items=Milestone.Current().Select(m=>new {
                id=m.Id,name=m.Name,description=m.Description,category=m.Category,threshold=m.Threshold,
                label=m.Label,blurb=m.Blurb,color=m.Color
            }) });
    }

    [Authorize(Policy="RequiresElevation")]
    [HttpGet("admin")]
    public IActionResult ReadAdmin()
    {
        lock(AchievementService.ConfigurationLock) return Snapshot();
    }

    [Authorize(Policy="RequiresElevation")]
    [HttpPost("admin")]
    public IActionResult SaveAdmin([FromBody] AdminRequest request)
    {
        var key=request.Credential?.Trim()??"";
        var items=request.Items;
        if (string.IsNullOrWhiteSpace(request.MemberName) || request.MemberName.Length>40 ||
            !System.Text.RegularExpressions.Regex.IsMatch(request.MemberColor??"", @"\A#[0-9a-fA-F]{6}\z")) return BadRequest();
        if (items is null || items.Length>200 || items.Any(m=>m is null || !m.Valid())
            || items.Select(m=>m.Id).Distinct().Count()!=items.Length
            || (key.Length>0 && (request.Clear || !ReviewMetadata.Valid(key)))) return BadRequest();
        lock(AchievementService.ConfigurationLock) {
            var plugin=Plugin.Instance!;
            var cfg=plugin.Configuration;
            if (cfg.CatalogRevision!=request.Revision) return Conflict();
            if (Milestone.Current().Any(m=>!items.Any(n=>n.Id==m.Id))) return BadRequest();
            if (request.Clear || key.Length>0) ReviewMetadata.SetKey(key);
            cfg.MemberName=request.MemberName.Trim();
            cfg.MemberColor=request.MemberColor!;
            cfg.CustomMilestones=items.ToList();
            cfg.CatalogRevision++;
            plugin.UpdateConfiguration(cfg);
            return Snapshot();
        }
    }
}
