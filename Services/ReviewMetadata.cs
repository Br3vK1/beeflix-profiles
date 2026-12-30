using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Collections.Concurrent;

namespace BeeFlix.Profiles.Services;

internal sealed record ReviewMetadata(string Title,int? Year,string? Poster)
{
    private static readonly HttpClient Client = new(new HttpClientHandler { AllowAutoRedirect=false }) {
        Timeout=TimeSpan.FromSeconds(5)
    };
    private static readonly SemaphoreSlim[] Gates = Enumerable.Range(0,4).Select(_=>new SemaphoreSlim(1)).ToArray();
    private static readonly ConcurrentDictionary<string,DateTime> Retry = new();
    private static string Secret => Path.Combine(Plugin.Storage,"tmdb.key");
    private static readonly ConcurrentDictionary<string,(DateTime Expiry,string[] Paths)> Galleries=new();
    internal static async Task<string[]> Backdrops(string kind,int number,CancellationToken ct)
    {
        var key=kind+"/"+number;
        if(!Configured) return [];
        var gate=Gates[number%Gates.Length];
        await gate.WaitAsync(ct);
        try {
            if(Galleries.TryGetValue(key,out var cached)&&cached.Expiry>DateTime.UtcNow) return cached.Paths;
            var secret=(await File.ReadAllTextAsync(Secret,ct)).Trim();
            if(!Valid(secret))return [];
            var bearer=secret.Contains('.');
            var url="https://api.themoviedb.org/3/"+key+"/images";
            using var request=new HttpRequestMessage(HttpMethod.Get,bearer?url:url+"?api_key="+secret);
            if(bearer)request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",secret);
            using var response=await Client.SendAsync(request,ct);
            response.EnsureSuccessStatusCode();
            using var doc=JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            var paths=doc.RootElement.GetProperty("backdrops").EnumerateArray()
                .Select(x=>x.GetProperty("file_path").GetString()??"")
                .Where(x=>Regex.IsMatch(x,@"\A/[a-zA-Z0-9_-]{1,96}\.(jpg|png|webp)\z"))
                .Distinct().ToArray();
            if(Galleries.Count>=256)Galleries.Clear();
            Galleries[key]=(DateTime.UtcNow.AddMinutes(30),paths);
            return paths;
        } finally {gate.Release();}
    }
    internal static bool Configured => File.Exists(Secret);
    internal static bool Valid(string key) => Regex.IsMatch(key,@"\A(?:[a-fA-F0-9]{32}|[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+)\z") && key.Length<=4096;
    internal static void SetKey(string key)
    {
        if (key.Length==0) { if (Configured) File.Delete(Secret); }
        else Write(Secret,key);
        Retry.Clear(); Galleries.Clear();
    }

    private static void Write(string file,string data)
    {
        Directory.CreateDirectory(Plugin.Storage);
        var tmp=file+"."+Guid.NewGuid().ToString("N");
        try {
            var options=new FileStreamOptions { Mode=FileMode.CreateNew, Access=FileAccess.Write };
            if (!OperatingSystem.IsWindows()) options.UnixCreateMode=UnixFileMode.UserRead|UnixFileMode.UserWrite;
            using (var writer=new StreamWriter(new FileStream(tmp,options))) writer.Write(data);
            File.Move(tmp,file,true);
        } finally { File.Delete(tmp); }
    }

    internal static async Task<ReviewMetadata?> Resolve(string? id,bool tv,string? local,int? year,CancellationToken token)
    {
        if (!int.TryParse(id,out var number) || number<=0) return null;
        var kind=tv?"tv":"movie";
        var key=kind+"-"+number;
        var file=Path.Combine(Plugin.Storage,key+".json");
        ReviewMetadata? saved=null;
        var gate=Gates[number%Gates.Length];
        try {
            await gate.WaitAsync(token);
            try {
                if (File.Exists(file)) {
                    try { saved=JsonSerializer.Deserialize<ReviewMetadata>(File.ReadAllText(file)); }
                    catch (JsonException) { }
                }
                if (!string.IsNullOrWhiteSpace(local)) {
                    var next=new ReviewMetadata(local,year,saved?.Poster);
                    if (next!=saved) Write(file,JsonSerializer.Serialize(next));
                    return next;
                }
                if (saved?.Poster!=null || !Configured || (Retry.TryGetValue(key,out var until) && until>DateTime.UtcNow)) return saved;
                var secret=File.ReadAllText(Secret).Trim();
                if (!Valid(secret)) return saved;
                var url=$"https://api.themoviedb.org/3/{kind}/{number}?language=en-US";
                var bearer=secret.Contains('.');
                using var req=new HttpRequestMessage(HttpMethod.Get,bearer?url:url+"&api_key="+secret);
                if (bearer) req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",secret);
                Retry[key]=DateTime.UtcNow.AddMinutes(5);
                using var response=await Client.SendAsync(req,token);
                if (!response.IsSuccessStatusCode) return saved;
                using var doc=JsonDocument.Parse(await response.Content.ReadAsStringAsync(token));
                string? Field(string name)=>doc.RootElement.TryGetProperty(name,out var prop) && prop.ValueKind==JsonValueKind.String?prop.GetString():null;
                var title=Field(tv?"name":"title");
                if (string.IsNullOrWhiteSpace(title)) return saved;
                var date=Field(tv?"first_air_date":"release_date");
                var poster=Field("poster_path");
                if (!Regex.IsMatch(poster??"", @"\A/[A-Za-z0-9_-]+\.(jpg|png|webp)\z")) poster=null;
                saved=new ReviewMetadata(title,date?.Length>=4 && int.TryParse(date[..4],out var y)?y:saved?.Year,poster);
                Write(file,JsonSerializer.Serialize(saved));
                Retry[key]=DateTime.UtcNow.AddDays(1);
                return saved;
            } finally { gate.Release(); }
        } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or HttpRequestException or OperationCanceledException or JsonException or InvalidOperationException or FormatException) {
            return saved;
        }
    }
}
