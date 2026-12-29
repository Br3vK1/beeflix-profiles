using System.Text.RegularExpressions;
namespace BeeFlix.Profiles.Services;

public sealed class Milestone
{
    public string Id {get;set;} = "";
    public string Name {get;set;} = "";
    public string Description {get;set;} = "";
    public string Category {get;set;} = "";
    public int Threshold {get;set;}
    public string Label {get;set;} = "";
    public string Blurb {get;set;} = "";
    public string Color {get;set;} = "";

    internal static Milestone Review(int count,string name,string label,string color) => new() {
        Id="review-"+count, Category="Reviews", Name=name, Threshold=count, Label=label, Color=color,
        Description=count==1?"Write your first review.":$"Write {count} reviews.",
        Blurb=count==1?"Published a first review.":$"Published {count} reviews."
    };

    internal static Milestone[] Current() =>
        Plugin.Instance?.Configuration.CustomMilestones is {Count: >0} saved ? saved.ToArray() : AchievementService.Defaults().ToArray();

    internal bool Valid() => Regex.IsMatch(Id??"", @"\A[a-z0-9-]{1,64}\z") && Id != RewardCatalog.DefaultId
        && Category is "Movies" or "TV" or "Reviews" && Threshold is >=1 and <=1000000
        && !string.IsNullOrWhiteSpace(Name) && Name.Length<=64 && !string.IsNullOrWhiteSpace(Label) && Label.Length<=40
        && Description is {Length: <=200} && Blurb is {Length: <=200}
        && Regex.IsMatch(Color??"", @"\A#[0-9a-fA-F]{6}\z");
}
