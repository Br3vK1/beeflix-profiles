using Jellyfin.Data.Enums;
using Jellyfin.Database.Implementations.Entities;
using MediaBrowser.Controller.Dto;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.TV;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Logging;

namespace BeeFlix.Profiles.Services;

/// <summary>
/// Calculates BeeFlix milestones from Jellyfin's per-user playback state and persists
/// permanent unlocks. BeeFlix never writes to Jellyfin playback data.
/// </summary>
public sealed class AchievementService
{
    internal static readonly object ConfigurationLock = new();
    private readonly object _eventEvaluationLock = new();
    private readonly Dictionary<Guid, Timer> _evaluationTimers = new();

    private static readonly AchievementDefinition[] MovieMilestones =
    [
        new("movie-reel-deal", "Reel Deal", "Watch 10 movies.", "Movies", 10),
        new("movie-double-feature", "Double Feature", "Watch 25 movies.", "Movies", 25),
        new("movie-popcorn-regular", "Popcorn Regular", "Watch 50 movies.", "Movies", 50),
        new("movie-film-enthusiast", "Film Enthusiast", "Watch 100 movies.", "Movies", 100),
        new("movie-film-buff", "Film Buff", "Watch 250 movies.", "Movies", 250),
        new("movie-movie-addict", "Movie Addict", "Watch 500 movies.", "Movies", 500),
        new("movie-master-archivist", "Master Archivist", "Watch 1,000 movies.", "Movies", 1000),
        new("movie-legendary-viewer", "Legendary Viewer", "Watch 2,500 movies.", "Movies", 2500)
    ];

    private static readonly AchievementDefinition[] SeriesMilestones =
    [
        new("tv-pilot-season", "Pilot Season", "Complete 1 series.", "TV", 1),
        new("tv-binge-watcher", "Binge Watcher", "Complete 5 series.", "TV", 5),
        new("tv-series-regular", "Series Regular", "Complete 10 series.", "TV", 10),
        new("tv-tv-enthusiast", "TV Enthusiast", "Complete 25 series.", "TV", 25),
        new("tv-small-screen-veteran", "Small Screen Veteran", "Complete 50 series.", "TV", 50),
        new("tv-television-legend", "Television Legend", "Complete 100 series.", "TV", 100),
        new("tv-ultimate-binger", "Ultimate Binger", "Complete 250 series.", "TV", 250)
    ];

    internal static IEnumerable<Milestone> Defaults() =>
        MovieMilestones.Concat(SeriesMilestones).Select(d => {
            var label = RewardCatalog.BuiltIn(d.Id);
            return new Milestone { Id=d.Id, Name=d.Name, Description=d.Description, Category=d.Category, Threshold=d.Threshold,
                Label=label.Name, Blurb=label.Description, Color=label.Color };
        }).Concat(new[] {
            Milestone.Review(1,"First Impression","Fresh Take","#65CCB7"),
            Milestone.Review(5,"Finding Your Voice","BeeFlix Regular","#71B6F4"),
            Milestone.Review(10,"The Review Column","Resident Critic","#C19AF7"),
            Milestone.Review(25,"By Popular Demand","Staff Writer","#F29673"),
            Milestone.Review(50,"The Final Word","Editor in Chief","#F2C94C")
        });

    private readonly ILibraryManager _library;
    private readonly IUserDataManager _userData;
    private readonly IUserManager _users;
    private readonly ILogger<AchievementService> _logger;

    public AchievementService(ILibraryManager library, IUserDataManager userData, IUserManager users, ILogger<AchievementService> logger)
    {
        _library = library;
        _userData = userData;
        _users = users;
        _logger = logger;
        _userData.UserDataSaved += OnUserDataSaved;
    }

    private void OnUserDataSaved(object? sender, UserDataSaveEventArgs args)
    {
        // PlaybackProgress fires repeatedly while someone watches. Recalculate only
        // after a completed playback or explicit watched-state change, with a short
        // debounce so batch updates settle before we inspect the library.
        if (args.SaveReason is not (MediaBrowser.Model.Entities.UserDataSaveReason.PlaybackFinished
            or MediaBrowser.Model.Entities.UserDataSaveReason.TogglePlayed))
        {
            return;
        }

        lock (_eventEvaluationLock)
        {
            if (_evaluationTimers.TryGetValue(args.UserId, out var existing))
            {
                existing.Change(TimeSpan.FromSeconds(10), Timeout.InfiniteTimeSpan);
            }
            else
            {
                _evaluationTimers[args.UserId] = new Timer(
                    _ => EvaluateUserAchievements(args.UserId),
                    null,
                    TimeSpan.FromSeconds(10),
                    Timeout.InfiniteTimeSpan);
            }
        }
    }

    private void EvaluateUserAchievements(Guid userId)
    {
        lock (_eventEvaluationLock)
        {
            if (_evaluationTimers.Remove(userId, out var timer))
                timer.Dispose();
        }

        _ = Task.Run(() =>
        {
            try
            {
                var user = _users.GetUserById(userId);
                if (user is not null) GetAchievements(user);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Background achievement refresh failed for user {UserId}", userId);
            }
        });
    }

    public object GetAchievements(User user, int? reviews = null)
    {
        ArgumentNullException.ThrowIfNull(user);

        lock (ConfigurationLock)
        {
            var plugin = Plugin.Instance ?? throw new InvalidOperationException("BeeFlix Profiles is not initialized.");
            var configuration = plugin.Configuration;
            configuration.CompletedSeries ??= [];
            configuration.AchievementUnlocks ??= [];
            configuration.AchievementInitializedUsers ??= [];

            var completedSeriesBefore = configuration.CompletedSeries.Count;
            var genres = new Dictionary<string,int>(StringComparer.OrdinalIgnoreCase);
            void Tally(BaseItem item)
            {
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var raw in item.Genres) {
                    if (string.IsNullOrWhiteSpace(raw)) continue;
                    var genre = raw.Trim() switch {
                        "Science Fiction" or "Sci-Fi & Fantasy" => "Sci-Fi",
                        "Action & Adventure" => "Action",
                        var value => value
                    };
                    if (seen.Add(genre)) genres[genre] = genres.GetValueOrDefault(genre)+1;
                }
            }
            var movieCount = CountWatchedMovies(user,Tally);
            var watchedSeriesCount = CountWatchedSeries(user,Tally);
            var completedSeriesCount = CountCompletedSeries(user);
            var changed = configuration.CompletedSeries.Count != completedSeriesBefore;
            var now = DateTimeOffset.UtcNow;
            var userId = user.Id.ToString("N");
            var previouslyInitialized = configuration.AchievementInitializedUsers.Contains(userId, StringComparer.OrdinalIgnoreCase);

            var allMilestones = Milestone.Current().Select(m => (
                Definition: new AchievementDefinition(m.Id,m.Name,m.Description,m.Category,m.Threshold),
                Count: m.Category switch { "Movies" => movieCount, "TV" => completedSeriesCount, _ => reviews ?? 0 }
            )).ToArray();

            foreach (var milestone in allMilestones)
            {
                if (milestone.Count < milestone.Definition.Threshold) continue;

                var alreadyUnlocked = configuration.AchievementUnlocks.Any(entry =>
                    string.Equals(entry.UserId, userId, StringComparison.OrdinalIgnoreCase)
                    && string.Equals(entry.AchievementId, milestone.Definition.Id, StringComparison.OrdinalIgnoreCase));

                if (!alreadyUnlocked)
                {
                    configuration.AchievementUnlocks.Add(new AchievementUnlockRecord
                    {
                        UserId = userId,
                        AchievementId = milestone.Definition.Id,
                        UnlockedAt = now.ToString("O", System.Globalization.CultureInfo.InvariantCulture),
                        Retroactive = !previouslyInitialized
                    });
                    changed = true;
                }
            }

            if (!previouslyInitialized)
            {
                configuration.AchievementInitializedUsers.Add(userId);
                changed = true;
            }

            var achievementRows = allMilestones.Select(m => BuildAchievementRow(
                m.Definition, m.Count, configuration.AchievementUnlocks, userId)).ToArray();

            if (changed) plugin.UpdateConfiguration(configuration);

            return new { userId, movieCount, watchedSeriesCount, completedSeriesCount, taste = genres.OrderByDescending(pair=>pair.Value).ThenBy(pair=>pair.Key).Take(6).Select(pair=>new {name=pair.Key,count=pair.Value}).ToArray(), achievements = achievementRows };
        }
    }

    public static string? GetAchievementName(string achievementId)
    {
        return Milestone.Current()
            .FirstOrDefault(definition => string.Equals(definition.Id, achievementId, StringComparison.OrdinalIgnoreCase))
            ?.Name;
    }

    private static readonly Guid IntroId = new("6878733611ee34d990d5407abaecc193");

    internal static bool IsPreroll(BaseItem item) =>
        item.Id == IntroId ||
        item.Path?.StartsWith("/media/prerolls/", StringComparison.Ordinal) == true;

    private int CountWatchedMovies(User user, Action<BaseItem> tally)
    {
        var query = new InternalItemsQuery(user)
        {
            IncludeItemTypes = [BaseItemKind.Movie],
            Recursive = true,
            IsVirtualItem = false,
            EnableTotalRecordCount = false
        };

        var movies = _library.GetItemsResult(query).Items
            .Where(item => item is not null && item.IsVisible(user) && !item.IsVirtualItem && !IsPreroll(item))
            .ToArray();

        if (movies.Length == 0) return 0;

        var data = _userData.GetUserDataBatch(movies, user);
        var watched = movies.Where(movie => data.TryGetValue(movie.Id, out var state) && state.Played).ToArray();
        foreach (var movie in watched) tally(movie);
        return watched.Length;
    }

    private int CountWatchedSeries(User user, Action<BaseItem> tally)
    {
        var seriesQuery = new InternalItemsQuery(user)
        {
            IncludeItemTypes = [BaseItemKind.Series],
            Recursive = true,
            IsVirtualItem = false,
            EnableTotalRecordCount = false
        };

        var seriesItems = _library.GetItemsResult(seriesQuery).Items
            .OfType<Series>()
            .Where(series => series.IsVisible(user) && !series.IsVirtualItem)
            .ToArray();

        var episodeQuery = new InternalItemsQuery(user)
        {
            IncludeItemTypes = [BaseItemKind.Episode],
            Recursive = true,
            IsVirtualItem = false,
            EnableTotalRecordCount = false
        };

        var watchedSeriesKeys = _library.GetItemsResult(episodeQuery).Items
            .OfType<Episode>()
            .Where(episode => !episode.IsMissingEpisode
                && !episode.IsVirtualItem
                && episode.IsVisible(user)
                && episode.ParentIndexNumber is > 0
                && (episode.PremiereDate is null || episode.PremiereDate <= DateTime.UtcNow)
                && !string.IsNullOrWhiteSpace(episode.SeriesPresentationUniqueKey))
            .DistinctBy(episode => episode.Id)
            .ToArray();

        var states = watchedSeriesKeys.Length > 0
            ? _userData.GetUserDataBatch(watchedSeriesKeys, user)
            : new Dictionary<Guid, UserItemData>();

        var watchedKeys = watchedSeriesKeys
            .Where(episode => states.TryGetValue(episode.Id, out var state) && state.Played)
            .Select(episode => episode.SeriesPresentationUniqueKey)
            .ToHashSet(StringComparer.Ordinal);

        return seriesItems.Count(series =>
        {
            try
            {
                var key = series.GetPresentationUniqueKey();
                if (string.IsNullOrWhiteSpace(key) || !watchedKeys.Contains(key)) return false;
                tally(series);
                return true;
            }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "Could not read presentation key for series {SeriesId}", series.Id);
                return false;
            }
        });
    }

    private int CountCompletedSeries(User user)
    {
        var seriesQuery = new InternalItemsQuery(user)
        {
            IncludeItemTypes = [BaseItemKind.Series],
            Recursive = true,
            IsVirtualItem = false,
            EnableTotalRecordCount = false
        };

        var seriesItems = _library.GetItemsResult(seriesQuery).Items
            .OfType<Series>()
            .Where(series => series.IsVisible(user) && !series.IsVirtualItem)
            .ToArray();

        var episodeQuery = new InternalItemsQuery(user)
        {
            IncludeItemTypes = [BaseItemKind.Episode],
            Recursive = true,
            IsVirtualItem = false,
            EnableTotalRecordCount = false
        };

        // Load the eligible episode set once for this member, then batch-read
        // playstate. This avoids one database query per series on large libraries.
        var eligibleEpisodes = _library.GetItemsResult(episodeQuery).Items
            .OfType<Episode>()
            .Where(episode => !episode.IsMissingEpisode
                && !episode.IsVirtualItem
                && episode.IsVisible(user)
                && episode.ParentIndexNumber is > 0
                && (episode.PremiereDate is null || episode.PremiereDate <= DateTime.UtcNow)
                && !string.IsNullOrWhiteSpace(episode.SeriesPresentationUniqueKey))
            .DistinctBy(episode => episode.Id)
            .ToArray();

        var episodesBySeries = eligibleEpisodes
            .GroupBy(episode => episode.SeriesPresentationUniqueKey, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.ToArray(), StringComparer.Ordinal);
        var states = eligibleEpisodes.Length > 0
            ? _userData.GetUserDataBatch(eligibleEpisodes, user)
            : new Dictionary<Guid, UserItemData>();

        var userId = user.Id.ToString("N");
        var plugin = Plugin.Instance ?? throw new InvalidOperationException("BeeFlix Profiles is not initialized.");
        var configuration = plugin.Configuration;
        configuration.CompletedSeries ??= [];

        var knownCompletions = configuration.CompletedSeries
            .Where(entry => string.Equals(entry.UserId, userId, StringComparison.OrdinalIgnoreCase))
            .Select(entry => entry.SeriesId)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        foreach (var series in seriesItems)
        {
            var seriesId = series.Id.ToString("N");
            if (knownCompletions.Contains(seriesId)) continue;

            try
            {
                var seriesKey = series.GetPresentationUniqueKey();
                if (string.IsNullOrWhiteSpace(seriesKey)
                    || !episodesBySeries.TryGetValue(seriesKey, out var seriesEpisodes)
                    || seriesEpisodes.Length == 0)
                {
                    continue;
                }

                if (seriesEpisodes.All(episode => states.TryGetValue(episode.Id, out var state) && state.Played))
                {
                    configuration.CompletedSeries.Add(new CompletedSeriesRecord
                    {
                        UserId = userId,
                        SeriesId = seriesId,
                        SeriesName = series.Name ?? string.Empty,
                        CompletedAt = DateTimeOffset.UtcNow.ToString("O", System.Globalization.CultureInfo.InvariantCulture)
                    });
                    knownCompletions.Add(seriesId);
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Could not evaluate completion for series {SeriesId} and user {UserId}", series.Id, user.Id);
            }
        }

        // The configuration is persisted by GetAchievements after the full calculation.
        return configuration.CompletedSeries.Count(entry =>
            string.Equals(entry.UserId, userId, StringComparison.OrdinalIgnoreCase));
    }

    private static object BuildAchievementRow(
        AchievementDefinition definition,
        int currentCount,
        IReadOnlyCollection<AchievementUnlockRecord> unlocks,
        string userId)
    {
        var unlock = unlocks.FirstOrDefault(entry =>
            string.Equals(entry.UserId, userId, StringComparison.OrdinalIgnoreCase)
            && string.Equals(entry.AchievementId, definition.Id, StringComparison.OrdinalIgnoreCase));

        return new
        {
            id = definition.Id,
            name = definition.Name,
            description = definition.Description,
            category = definition.Category,
            threshold = definition.Threshold,
            currentCount,
            progress = Math.Clamp((double)currentCount / definition.Threshold, 0d, 1d),
            unlocked = unlock is not null,
            unlockedAt = unlock?.UnlockedAt,
            retroactive = unlock?.Retroactive ?? false
        };
    }

    private sealed record AchievementDefinition(string Id, string Name, string Description, string Category, int Threshold);
}

public sealed class CompletedSeriesRecord
{
    public string UserId { get; set; } = string.Empty;
    public string SeriesId { get; set; } = string.Empty;
    public string SeriesName { get; set; } = string.Empty;
    public string CompletedAt { get; set; } = string.Empty;
}

public sealed class AchievementUnlockRecord
{
    public string UserId { get; set; } = string.Empty;
    public string AchievementId { get; set; } = string.Empty;
    public string UnlockedAt { get; set; } = string.Empty;
    public bool Retroactive { get; set; }
}
