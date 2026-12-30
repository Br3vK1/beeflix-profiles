using BeeFlix.Profiles.Services;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;

namespace BeeFlix.Profiles;

public sealed class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    public Plugin(IApplicationPaths paths, IXmlSerializer xmlSerializer) : base(paths, xmlSerializer) {
        Storage = Path.Combine(paths.DataPath, "BeeFlixProfiles");
        Instance = this;
    }
    internal static string Storage { get; private set; } = "";
    public static Plugin? Instance { get; private set; }
    public override string Name => "BeeFlix Profiles";
    public override Guid Id => Guid.Parse("db13b58d-c0e2-4d13-a27a-9e6b8f3b4f21");
    public IEnumerable<PluginPageInfo> GetPages() => new[]
    {
        new PluginPageInfo { Name = "BeeFlixProfilesAdmin", DisplayName = "BeeFlix Profiles settings", EmbeddedResourcePath = "BeeFlix.Profiles.Web.admin.html", EnableInMainMenu = false },
        new PluginPageInfo { Name = "beeflix-profiles", DisplayName = "BeeFlix Community", EmbeddedResourcePath = "BeeFlix.Profiles.Web.profiles.html", EnableInMainMenu = false },
        new PluginPageInfo { Name = "beeflix-profiles.js", EmbeddedResourcePath = "BeeFlix.Profiles.Web.profiles.js" }
    };
}

public sealed class PluginConfiguration : BasePluginConfiguration
{
    public List<Milestone> CustomMilestones { get; set; } = [];
    public string MemberName {get;set;} = "Community Member";
    public string MemberColor {get;set;} = "#F2C94C";
    public List<Showcase> Showcases { get; set; } = [];
    public int CatalogRevision { get; set; }
    public bool Enabled { get; set; } = true;
    public int MaximumReviewsPerPage { get; set; } = 50;
    public List<CompletedSeriesRecord> CompletedSeries { get; set; } = [];
    public List<AchievementUnlockRecord> AchievementUnlocks { get; set; } = [];
    public List<string> AchievementInitializedUsers { get; set; } = [];
    public List<EquippedRewardRecord> EquippedRewards { get; set; } = [];
}

public sealed class EquippedRewardRecord
{
    public string UserId { get; set; } = string.Empty;
    public string RewardId { get; set; } = BeeFlix.Profiles.Services.RewardCatalog.DefaultId;
}

public sealed class Showcase
{
    public Guid Owner {get;set;}
    public string Bio {get;set;} = "";
    public string Accent {get;set;} = "#83E6FF";
    public List<Guid> Favorites {get;set;} = [];
    public Guid Banner {get;set;}
    public int BackdropIndex {get;set;}
    public string BannerPath {get;set;} = "";
    public int FocusY {get;set;} = 50;
    public int Focus {get;set;} = 50;
    public List<string> Pins {get;set;} = [];
    public List<string> Layout {get;set;} = [];
}
