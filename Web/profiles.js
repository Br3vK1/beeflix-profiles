(() => {
  'use strict';

  function mount(pageRoot) {
  if (!pageRoot) {
    console.error('[BeeFlix Profiles] No active Community page root was found.');
    return;
  }
  const $ = (selector) => pageRoot.querySelector(selector);
  const status = $('#bf-status');
  const profileContainer = $('#bf-profile-result');
  const feedContainer = $('#bf-community-feed');
  const pickerToggle = $('#bf-member-picker-toggle');
  const memberPicker = $('.bf-member-picker');
  const pickerMenu = $('#bf-member-picker-menu');
  const selectedName = $('#bf-selected-name');
  const selectedAvatar = $('#bf-selected-avatar');
  const memberSearch = $('#bf-member-search');
  const memberList = $('#bf-member-list');

  if (!status || !profileContainer || !feedContainer || !pickerToggle || !pickerMenu ||
      !selectedName || !selectedAvatar || !memberSearch || !memberList) {
    console.error('[BeeFlix Profiles] Expected page elements were not found.');
    return;
  }

  if (!window.ApiClient) {
    status.textContent = 'The page loaded, but Jellyfin ApiClient is unavailable. Refresh Jellyfin and try again.';
    status.classList.add('bf-error');
    return;
  }

  // Jellyfin may reuse the page root while replacing its child elements. A boolean
  // flag on the root is not sufficient: it can suppress initialization even though
  // all the controls it was bound to have been replaced. Track the actual elements.
  const instanceMap = window.__BeeFlixProfilesPageInstances
    || (window.__BeeFlixProfilesPageInstances = new WeakMap());
  const previousInstance = instanceMap.get(pageRoot);
  if (previousInstance &&
      previousInstance.status === status &&
      previousInstance.profileContainer === profileContainer &&
      previousInstance.pickerToggle === pickerToggle &&
      previousInstance.memberList === memberList) {
    console.info('[BeeFlix Profiles] This page instance is already initialized; skipping duplicate execution.');
    return;
  }
  window.__bfCurrentProfile?.cleanup();
  let disposed=false;
  const pickerHome=memberPicker?.parentElement;
  window.BeeFlixProfilesPageInitialized = true;

  let activeView = 'community';
  let activityRequestSequence = 0;

  const appTopbar = document.createElement('header');
  appTopbar.className = 'bf-app-topbar';
  appTopbar.setAttribute('aria-label', 'BeeFlix navigation');
  const appBack = document.createElement('button');
  appBack.type = 'button';
  appBack.className = 'bf-app-back';
  appBack.setAttribute('aria-label', 'Back');
  appBack.innerHTML = '<span class="material-icons" aria-hidden="true">arrow_back</span><span class="bf-app-back-label">Back</span>';
  const appBrand = document.createElement('div');
  appBrand.className = 'bf-app-topbar-brand';
  appBrand.innerHTML = '<span class="material-icons" aria-hidden="true">groups</span><span>BEEFLIX</span>';
  const appSearch = document.createElement('div');
  appSearch.className = 'bf-profile-searchbar';
  appSearch.setAttribute('role', 'search');
  appTopbar.append(appBack, appSearch, appBrand);
  const appTopbarSpacer = document.createElement('div');
  appTopbarSpacer.className = 'bf-app-topbar-spacer';
  pageRoot.prepend(appTopbarSpacer);
  pageRoot.appendChild(appTopbar);

  // Jellyfin is an SPA and can retain hidden plugin pages in the DOM.
  // Hide its native header only while this BeeFlix page is genuinely visible.
  function isBeeFlixPageVisible() {
    if (!pageRoot.isConnected || pageRoot.getClientRects().length === 0) return false;
    for (let node = pageRoot; node && node !== document.body; node = node.parentElement) {
      if (node.hidden || node.getAttribute('aria-hidden') === 'true') return false;
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.contentVisibility === 'hidden') return false;
    }
    return true;
  }
  const communityBack=btn('',()=>showCommunity(),'bc-return');
  communityBack.setAttribute('aria-label','Back to Community');
  communityBack.title='Back to Community';
  communityBack.append(el('span','','Community'));
  let returnPosition=null;
  function syncCommunityBack(active){
    if(!active||activeView!=='profile'){
      if(communityBack.isConnected)communityBack.remove();
      return;
    }
    const left=Array.from(document.querySelectorAll('.skinHeader .headerLeft')).find(n=>n.getClientRects().length);
    const host=left||pageRoot;
    if(communityBack.parentElement!==host){
      communityBack.classList.toggle('bc-fixed',!left);
      host.insertBefore(communityBack,left?.querySelector(':scope > .pageTitle')||null);
    }
  }
  function syncBeeFlixHeaderState() {
    if(disposed)return;
    const active = isBeeFlixPageVisible();
    syncCommunityBack(active);
    if (document.body.classList.contains('bf-beeflix-page-active') !== active) {
      document.body.classList.toggle('bf-beeflix-page-active', active);
    }
    const display=active?'grid':'none';
    if(appTopbar.style.display!==display)appTopbar.style.display=display;
    
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta && active) {
      if (!themeMeta.dataset.bfOriginalTheme) themeMeta.dataset.bfOriginalTheme = themeMeta.content || '#101827';
      themeMeta.content = '#131d2c';
    } else if (themeMeta && !active && themeMeta.dataset.bfOriginalTheme) {
      themeMeta.content = themeMeta.dataset.bfOriginalTheme;
      delete themeMeta.dataset.bfOriginalTheme;
    }
  }
  syncBeeFlixHeaderState();

  appBack.addEventListener('click', () => {
    if (activeView === 'profile') showCommunity();
    else if (activeView === 'achievements' && selectedMember) loadProfile(selectedMember, false);
    else window.location.hash = '#/home';
  });

  function setActiveView(view) {
    if(disposed)return;
    activeView = ['profile', 'achievements'].includes(view) ? view : 'community';
    syncCommunityBack(isBeeFlixPageVisible());
    const showProfile = activeView !== 'community';
    pageRoot.classList.toggle('bf-view-profile', activeView === 'profile');
    pageRoot.classList.toggle('bf-view-achievements', activeView === 'achievements');
    pageRoot.classList.toggle('bf-view-community', activeView === 'community');
    document.body.classList.toggle('bf-beeflix-profile-active', activeView === 'profile');
    const pickerHost = appSearch;
    if (pickerHost && memberPicker && memberPicker.parentElement !== pickerHost) pickerHost.appendChild(memberPicker);
    profileContainer.hidden = !showProfile;
    feedContainer.hidden = showProfile;
    if (showProfile) {
      profileContainer.removeAttribute('hidden');
      profileContainer.style.setProperty('display', 'block', 'important');
      profileContainer.style.setProperty('visibility', 'visible', 'important');
      profileContainer.style.setProperty('opacity', '1', 'important');
      profileContainer.style.setProperty('min-height', '1px', 'important');
    } else {
      profileContainer.style.removeProperty('min-height');
      profileContainer.style.removeProperty('display');
      profileContainer.style.removeProperty('visibility');
      profileContainer.style.removeProperty('opacity');
    }
  }

  function revealProfileContainer() {
    setActiveView('profile');
  }

  const buildLabel = $('#bf-build-version');
  if (buildLabel) {
    ApiClient.ajax({ type: 'GET', url: ApiClient.getUrl('/BeeFlixProfiles/health'), dataType: 'json' })
      .then(info => {
        buildLabel.textContent = 'Build ' + String(info.version || 'unknown');
        buildLabel.title = 'BeeFlix Profiles server build ' + String(info.version || 'unknown');
        pageRoot.querySelectorAll('.bf-profile-release-text').forEach(node => { node.textContent = buildLabel.textContent; });
      })
      .catch(error => {
        buildLabel.textContent = 'Build unavailable · health check failed';
        buildLabel.title = 'The page script is running, but the health endpoint could not be reached: ' + String(error);
        pageRoot.querySelectorAll('.bf-profile-release-text').forEach(node => { node.textContent = buildLabel.textContent; });
      });
  }

  let members = [];
  let selectedMember = null;
  let isMemberListOpen = false;
  let profileRequestSequence = 0;
  let profileState = { userId: null, total: 0, reviews: [], stats: null, achievements: null };
  let activityState = { items: [], visibleCount: 50, total: 0, loading: false };

  // Enhanced keeps historical events even after the original media is gone.
  async function prerollIds(values) {
    const excluded = new Set(['6878733611ee34d990d5407abaecc193']);
    const ids = [...new Set(values.map(normalizeId).filter(id => /^[a-f0-9]{32}$/.test(id)))];
    try {
      for (let start = 0; start < ids.length; start += 200) {
        const result = await ApiClient.ajax({
          type: 'POST', url: ApiClient.getUrl('/BeeFlixProfiles/preroll-ids'),
          data: JSON.stringify(ids.slice(start, start + 200)),
          contentType: 'application/json', dataType: 'json'
        });
        result.forEach(id => excluded.add(normalizeId(id)));
      }
    } catch (error) {
      console.warn('[BeeFlix Profiles] Using known intro exclusion only', error);
    }
    return excluded;
  }

  function activityItemId(entry) {
    return normalizeId(entry.Item?.Id || entry.item?.id || entry.ItemId || entry.itemId);
  }

  function normalizeId(value) {
    return String(value || '').replaceAll('-', '').toLocaleLowerCase();
  }

  function getHashParts() {
    const hash = window.location.hash || '';
    const separator = hash.indexOf('?');
    return {
      route: separator >= 0 ? hash.slice(0, separator) : hash,
      params: new URLSearchParams(separator >= 0 ? hash.slice(separator + 1) : '')
    };
  }

  function requestedProfileId() {
    const fromHash = getHashParts().params.get('profileUserId');
    if (fromHash) return fromHash;
    return new URL(window.location.href).searchParams.get('profileUserId');
  }

  function profileUrl(member) {
    const url = new URL(window.location.href);
    const parts = getHashParts();
    if (parts.route) {
      parts.params.set('profileUserId', member.userId);
      url.hash = parts.route + '?' + parts.params.toString();
    } else {
      url.searchParams.set('profileUserId', member.userId);
    }
    return url.toString();
  }

  function updateProfileUrl(member) {
    const url = new URL(window.location.href);
    const parts = getHashParts();
    if (parts.route) {
      if (member) parts.params.set('profileUserId', member.userId);
      else parts.params.delete('profileUserId');
      url.hash = parts.route + (parts.params.toString() ? '?' + parts.params.toString() : '');
    } else if (member) {
      url.searchParams.set('profileUserId', member.userId);
    } else {
      url.searchParams.delete('profileUserId');
    }
    window.history.replaceState(null, '', url.toString());
  }

  async function describeApiError(error) {
    const response = error && typeof error.status === 'number'
      ? error
      : error?.response && typeof error.response.status === 'number'
        ? error.response
        : null;

    if (response) {
      let body = '';
      try {
        const readable = typeof response.clone === 'function' ? response.clone() : response;
        if (typeof readable.text === 'function') body = (await readable.text()).trim();
        else body = String(response.responseText || response.data || '').trim();
      } catch (_) {
        body = '';
      }

      if (body) {
        try {
          const parsed = JSON.parse(body);
          body = [parsed.message || parsed.error, parsed.detail].filter(Boolean).join(' — ') || body;
        } catch (_) {}
      }
      const statusLabel = [response.status, response.statusText].filter(Boolean).join(' ');
      return body ? `HTTP ${statusLabel}: ${body}` : `HTTP ${statusLabel}`;
    }

    if (typeof error === 'string') return error;
    if (error?.message && error.message !== '[object Response]') return error.message;
    try {
      const serialized = JSON.stringify(error);
      if (serialized && serialized !== '{}') return serialized;
    } catch (_) {}
    return String(error);
  }

  function avatarUrl(userId, width = 96) {
    return ApiClient.getUrl(`/Users/${encodeURIComponent(userId)}/Images/Primary?width=${width}&quality=90`);
  }

  // Local SVG fallback keeps member cards consistent when no Jellyfin primary image exists.
  function fallbackAvatarUrl(name) {
    const initials = String(name || '?').trim().split(/\\s+/).slice(0, 2)
      .map(part => part.charAt(0).toLocaleUpperCase()).join('') || '?';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#f4d35e"/><stop offset="1" stop-color="#d9a928"/>
      </linearGradient></defs>
      <rect width="96" height="96" rx="48" fill="url(#g)"/>
      <circle cx="48" cy="35" r="17" fill="#252b38" opacity=".92"/>
      <path d="M15 86c2-20 15-31 33-31s31 11 33 31" fill="#252b38" opacity=".92"/>
      <text x="48" y="91" text-anchor="middle" font-family="Arial,sans-serif" font-size="1" fill="#252b38">${initials}</text>
    </svg>`;
    return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  }

  function useFallbackAvatar(image, name) {
    image.onerror = () => {
      image.onerror = null;
      image.src = fallbackAvatarUrl(name);
      image.classList.add('bf-avatar-fallback');
    };
  }

  function setPickerOpen(open) {
    isMemberListOpen = open;
    pickerMenu.hidden = !open;
    pickerToggle.setAttribute('aria-expanded', String(open));
    const icon = pickerToggle.querySelector('.bf-chevron');
    if (icon) icon.textContent = open ? 'expand_less' : 'expand_more';
    if (open) {
      memberSearch.value = '';
      renderMemberList('');
      memberSearch.focus();
    }
  }

  function renderMemberList(filterText) {
    const query = String(filterText || '').trim().toLocaleLowerCase();
    const visibleMembers = members.filter(member => member.userName.toLocaleLowerCase().includes(query));
    memberList.replaceChildren();

    if (!visibleMembers.length) {
      const empty = document.createElement('div');
      empty.className = 'bf-empty-members';
      empty.textContent = members.length ? 'No members match that search.' : 'No members are available.';
      memberList.appendChild(empty);
      return;
    }

    for (const member of visibleMembers) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'bf-member-option';
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(selectedMember?.userId === member.userId));
      button.dataset.userId = member.userId;

      const image = document.createElement('img');
      image.className = 'bf-member-avatar';
      image.alt = '';
      image.loading = 'lazy';
      image.src = avatarUrl(member.userId, 96);
      useFallbackAvatar(image, member.userName);

      const name = document.createElement('span');
      name.className = 'bf-member-name';
      name.textContent = member.userName;

      button.append(image, name);
      button.addEventListener('click', () => selectMember(member));
      memberList.appendChild(button);
    }
  }

  function selectMember(member, options = {}) {
    if(disposed)return;
    if(activeView==='community' && hubPage?.root.isConnected){
      const positions=[];
      for(let node=feedContainer.parentElement;node;node=node.parentElement){
        if(node.scrollTop)positions.push([node,node.scrollTop]);
      }
      returnPosition={positions,rail:hubPage.root.querySelector('.bc-rail').scrollLeft};
    }
    selectedMember = member;
    selectedName.textContent = member.userName;
    selectedAvatar.src = avatarUrl(member.userId, 96);
    selectedAvatar.alt = '';
    useFallbackAvatar(selectedAvatar, member.userName);
    selectedAvatar.hidden = false;
    setPickerOpen(false);
    renderMemberList(memberSearch.value);
    if (options.updateUrl !== false) updateProfileUrl(member);
    activityRequestSequence += 1; // invalidate any feed request started before this navigation
    revealProfileContainer();
    for(const [node] of returnPosition?.positions||[])node.scrollTop=0;
    loadProfile(member, false);
  }

  function addStat(container, label, value, iconName) {
    const card = document.createElement('div');
    card.className = 'bf-stat';
    const icon = document.createElement('span');
    icon.className = 'material-icons bf-stat-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = iconName;
    const valueNode = document.createElement('strong');
    valueNode.textContent = String(value);
    const labelNode = document.createElement('span');
    labelNode.className = 'bf-muted';
    labelNode.textContent = label;
    card.append(icon, valueNode, labelNode);
    container.appendChild(card);
  }

  function formatDate(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
  }

  function createRewardBadge(member, compact = false) {
    const badge = document.createElement('span');
    badge.className = 'bf-member-tag' + (compact ? ' is-compact' : '');
    badge.textContent = member?.tag || 'Community Member';
    badge.style.setProperty('--bf-member-tag-color', member?.tagColor || '#F2C94C');
    badge.title = member?.tag || 'Community Member';
    return badge;
  }

  async function openEditProfile(member) {
    const existing = pageRoot.querySelector('.bf-reward-editor-backdrop');
    if (existing) existing.remove();
    const backdrop = document.createElement('div');
    backdrop.className = 'bf-reward-editor-backdrop';
    const dialog = document.createElement('section');
    dialog.className = 'bf-reward-editor';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Edit profile reward');
    const heading = document.createElement('div');
    heading.className = 'bf-section-heading';
    const title = document.createElement('h2');
    title.textContent = 'Edit Profile';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'bf-community-back';
    close.textContent = 'Close';
    close.addEventListener('click', () => backdrop.remove());
    heading.append(title, close);
    const intro = document.createElement('p');
    intro.className = 'bf-muted';
    intro.textContent = 'Choose any title you have unlocked. Your achievements are permanent; your displayed title can change anytime.';
    const list = document.createElement('div');
    list.className = 'bf-reward-choice-list';
    const feedback = document.createElement('p');
    feedback.className = 'bf-status';
    feedback.setAttribute('role', 'status');
    dialog.append(heading, intro, list, feedback);
    backdrop.appendChild(dialog);
    backdrop.addEventListener('click', event => { if (event.target === backdrop) backdrop.remove(); });
    pageRoot.appendChild(backdrop);
    list.textContent = 'Loading your rewards…';
    try {
      const data = await ApiClient.ajax({
        type: 'GET',
        url: ApiClient.getUrl('/BeeFlixProfiles/users/' + encodeURIComponent(member.userId) + '/rewards'),
        dataType: 'json'
      });
      list.replaceChildren();
      const options = [{ id: 'community-member', name: data.defaultReward?.name || 'Community Member', color: data.defaultReward?.color || '#F2C94C', unlocked: true, description: 'The classic BeeFlix member title.' }, ...(data.rewards || [])];
      options.forEach(reward => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'bf-reward-choice' + (reward.equipped || data.equipped?.id === reward.id ? ' is-equipped' : '');
        row.disabled = !reward.unlocked;
        const badge = document.createElement('span');
        badge.className = 'bf-member-tag';
        badge.textContent = reward.name;
        badge.style.setProperty('--bf-member-tag-color', reward.color || '#F2C94C');
        const detail = document.createElement('small');
        detail.textContent = reward.unlocked ? (reward.description || 'Unlocked reward') : 'Locked · Earn the associated achievement';
        const state = document.createElement('span');
        state.className = 'bf-reward-choice-state';
        state.textContent = reward.unlocked ? ((reward.equipped || data.equipped?.id === reward.id) ? 'Equipped' : 'Equip') : 'Locked';
        row.append(badge, detail, state);
        row.addEventListener('click', async () => {
          try {
            state.textContent = 'Saving…';
            await ApiClient.ajax({
              type: 'PUT',
              url: ApiClient.getUrl('/BeeFlixProfiles/users/me/reward'),
              data: JSON.stringify({ rewardId: reward.id }),
              contentType: 'application/json',
              dataType: 'json'
            });
            member.tag = reward.name;
            member.tagColor = reward.color || '#F2C94C';
            feedback.textContent = 'Profile title updated.';
            backdrop.remove();
            loadProfile(member, false);
          } catch (error) {
            state.textContent = 'Try again';
            feedback.textContent = 'Could not equip that title. It may no longer be unlocked.';
            feedback.classList.add('bf-error');
          }
        });
        list.appendChild(row);
      });
    } catch (error) {
      list.textContent = 'Could not load your rewards. Check the plugin status and try again.';
    }
  }

  function buildReviewCard(review, member) {
    const article = document.createElement('article');
    article.className = 'bf-review';

    const posterFrame = document.createElement('div');
    posterFrame.className = 'bf-poster-frame';
    posterFrame.setAttribute('aria-hidden', 'true');

    const posterPlaceholder = document.createElement('div');
    posterPlaceholder.className = 'bf-poster-placeholder';
    posterPlaceholder.innerHTML = '<span class="material-icons">movie</span>';
    posterFrame.appendChild(posterPlaceholder);

    const itemId = String(review.jellyfinItemId || '');
    const local = /^[0-9a-f]{32}$/i.test(itemId);
    const remote = /^\/[\w-]+\.(jpg|png|webp)$/.test(review.posterPath || '');
    if (local || remote) {
      const poster = document.createElement('img');
      poster.className = 'bf-review-poster';
      poster.loading = 'lazy';
      poster.alt = '';
      poster.referrerPolicy = "no-referrer";
      poster.src = local ? ApiClient.getUrl(`/Items/${encodeURIComponent(itemId)}/Images/Primary?width=280&quality=85`) : "https://image.tmdb.org/t/p/w185" + review.posterPath;
      poster.onerror = () => poster.remove();
      poster.onload = () => posterPlaceholder.remove();
      posterFrame.appendChild(poster);
    }

    const details = document.createElement('div');
    details.className = 'bf-review-details';

    const top = document.createElement('div');
    top.className = 'bf-review-top';

    const mediaType = String(review.mediaType || 'media');
    const tmdbId = String(review.tmdbId || '');
    const isShow = /tv|series|show|episode/i.test(mediaType);
    const archived = !local && /^\d+$/.test(tmdbId);
    const title = document.createElement(archived ? 'button' : 'a');
    title.className = 'bf-review-title';
    title.textContent = review.title
      ? String(review.title)
      : 'Title unavailable';
    if (/^[0-9a-f]{32}$/i.test(itemId)) {
      title.href = `#/details?id=${encodeURIComponent(itemId)}`;
      title.title = 'Open this title in Jellyfin';
    } else if (archived) {
      title.type = 'button';
      title.style.cssText = 'background:none;border:none;padding:0;text-align:left;cursor:pointer;display:inline-block!important';
      title.title = 'Open on TMDB';
      title.addEventListener('click', () => window.open('https://www.themoviedb.org/' + (isShow ? 'tv/' : 'movie/') + tmdbId, '_blank', 'noopener,noreferrer'));
      if (!review.title) title.textContent = 'TMDB · ' + tmdbId;
    } else {
      title.removeAttribute('href');
    }

    const rating = document.createElement('span');
    rating.className = 'bf-rating';
    if (review.rating != null && Number.isFinite(Number(review.rating))) {
      rating.textContent = `★ ${Number(review.rating).toFixed(1).replace(/\.0$/, '')}/5`;
    } else {
      rating.textContent = 'Not rated';
      rating.classList.add('bf-rating-muted');
    }
    top.append(title, rating);

    const metadata = document.createElement('div');
    metadata.className = 'bf-review-meta';
    const kind = document.createElement('span');
    kind.className = 'bf-kind-pill';
    kind.textContent = isShow ? 'SERIES' : 'MOVIE';
    metadata.appendChild(kind);

    if (review.year != null && Number(review.year) > 1800) {
      const year = document.createElement('span');
      year.textContent = String(review.year);
      metadata.appendChild(year);
    }

    if (archived) {
      const status = document.createElement('span');
      status.textContent = 'No longer available';
      status.style.cssText = 'font-size:.78em;color:#c5cbd6;background:#767e9033;padding:3px 8px;border-radius:10px';
      metadata.appendChild(status);
    }

    const body = document.createElement('p');
    body.className = 'bf-review-content';
    body.textContent = review.content || 'Rated without a written review';

    const date = document.createElement('small');
    date.className = 'bf-review-date';
    date.textContent = formatDate(review.updatedAt || review.createdAt);

    const authorLine = document.createElement('div');
    authorLine.className = 'bf-review-author-line';
    const authorLink = document.createElement('a');
    authorLink.href = profileUrl(member);
    authorLink.textContent = member.userName;
    authorLink.addEventListener('click', event => { event.preventDefault(); selectMember(member); });
    authorLine.append(authorLink, createRewardBadge(member, true));
    article.style.setProperty('--bf-member-tag-color', member.tagColor || '#F2C94C');
    details.append(authorLine, top, metadata, body, date);
    article.append(posterFrame, details);
    return article;
  }


  function activityDate(timestamp) {
    const date = new Date(Number(timestamp));
    if (!Number.isFinite(date.getTime())) return '';
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }

  function activityMember(userId, userName) {
    return members.find(member => normalizeId(member.userId) === normalizeId(userId))
      || { userId: String(userId || ''), userName: String(userName || 'BeeFlix member') };
  }

  function buildActivityCard(entry) {
    const card = document.createElement('article');
    card.className = 'bf-activity-card';

    const member = activityMember(entry.UserId, entry.UserName);
    const avatarLink = document.createElement('a');
    avatarLink.className = 'bf-activity-avatar-link';
    avatarLink.href = profileUrl(member);
    avatarLink.title = 'Open member profile';
    avatarLink.addEventListener('click', event => {
      event.preventDefault();
      selectMember(member);
    });
    const avatar = document.createElement('img');
    avatar.className = 'bf-activity-avatar';
    avatar.alt = '';
    avatar.loading = 'lazy';
    avatar.src = avatarUrl(member.userId, 96);
    useFallbackAvatar(avatar, member.userName);
    avatarLink.appendChild(avatar);

    const body = document.createElement('div');
    body.className = 'bf-activity-body';
    const headline = document.createElement('p');
    headline.className = 'bf-activity-headline';
    const author = document.createElement('a');
    author.className = 'bf-activity-author';
    author.href = profileUrl(member);
    author.textContent = member.userName;
    author.addEventListener('click', event => {
      event.preventDefault();
      selectMember(member);
    });

    const type = String(entry.ActivityType || '');
    const verb = document.createElement('span');
    if (type === 'Reviewed') verb.textContent = ' reviewed ';
    else if (type === 'Favorited') verb.textContent = ' added to favorites ';
    else if (type === 'Watched') verb.textContent = entry.Completed ? ' finished watching ' : ' watched ';
    else if (type === 'AchievementUnlocked') verb.textContent = ' unlocked ';
    else verb.textContent = ' had activity on ';

    const item = entry.Item || {};
    const itemId = String(item.Id || '');
    const title = document.createElement('a');
    title.className = 'bf-activity-title';
    title.textContent = type === 'AchievementUnlocked'
      ? String(entry.AchievementName || 'an achievement')
      : String(item.SeriesName
        ? item.SeriesName + (item.SeasonNumber != null && item.EpisodeNumber != null
          ? ` · S${item.SeasonNumber}:E${item.EpisodeNumber} · ${item.Name || ''}` : '')
        : item.Name || 'an unavailable title');
    if (type === 'AchievementUnlocked') {
      title.href = profileUrl(member);
      title.title = 'View this member’s achievements';
      title.addEventListener('click', event => {
        event.preventDefault();
        selectMember(member);
      });
    } else if (/^[0-9a-f]{32}$/i.test(itemId)) {
      title.href = `#/details?id=${encodeURIComponent(itemId)}`;
      title.title = 'Open in Jellyfin';
    } else {
      title.removeAttribute('href');
    }

    headline.append(author, createRewardBadge(member, true), verb, title);
    body.appendChild(headline);

    if (type === 'Reviewed' && entry.Rating != null) {
      const rating = document.createElement('div');
      rating.className = 'bf-activity-rating';
      rating.textContent = `★ ${Number(entry.Rating).toFixed(1).replace(/\.0$/, '')}/5`;
      body.appendChild(rating);
    }
    if (type === 'Reviewed' && entry.Content) {
      const excerpt = document.createElement('p');
      excerpt.className = 'bf-activity-excerpt';
      excerpt.textContent = String(entry.Content);
      body.appendChild(excerpt);
    }
    if (type === 'Watched' && !entry.Completed && Number(entry.Progress) > 0) {
      const progress = document.createElement('span');
      progress.className = 'bf-activity-progress-label';
      progress.textContent = `Playback progress: ${Math.round(Math.max(0, Math.min(1, Number(entry.Progress))) * 100)}%`;
      body.appendChild(progress);
    }

    const time = document.createElement('time');
    time.className = 'bf-activity-time';
    time.textContent = activityDate(entry.Timestamp);
    if (Number.isFinite(Number(entry.Timestamp))) time.dateTime = new Date(Number(entry.Timestamp)).toISOString();
    body.appendChild(time);

    const visual = document.createElement('a');
    visual.className = 'bf-activity-visual';
    if (/^[0-9a-f]{32}$/i.test(itemId)) {
      visual.href = `#/details?id=${encodeURIComponent(itemId)}`;
      const poster = document.createElement('img');
      poster.loading = 'lazy';
      poster.alt = '';
      poster.src = ApiClient.getUrl(`/Items/${encodeURIComponent(itemId)}/Images/Primary?width=220&quality=85`);
      poster.onerror = () => { visual.textContent = '🎬'; };
      visual.appendChild(poster);
    } else {
      if (type === 'AchievementUnlocked') {
        visual.href = profileUrl(member);
        visual.textContent = '🏅';
        visual.title = 'View this member’s achievements';
        visual.addEventListener('click', event => {
          event.preventDefault();
          selectMember(member);
        });
      } else {
        visual.textContent = type === 'Reviewed' ? '★' : type === 'Favorited' ? '♥' : '▶';
        visual.setAttribute('aria-hidden', 'true');
      }
    }
    card.append(avatarLink, body, visual);
    return card;
  }

  let hubFilter='All', hubPage, hubTimer, hubRequest=0;
  function memberPhoto(m,size){
    const img=el('img','bc-photo');img.alt='';img.src=avatarUrl(m.userId,size);
    useFallbackAvatar(img,m.userName);return img;
  }
  function landscape(id,index=0){
    const img=el('img','bc-art');img.alt='';img.loading='lazy';img.src=art(id,true,index);
    img.onerror=()=>{img.onerror=()=>img.remove();img.src=art(id)};
    return img;
  }
  function showPicks(place,picks){
    clearInterval(hubTimer);
    place.replaceChildren(el('h2','','Community Picks'));
    if(!picks.length){
      const note=el('p','bc-note','Add a favorite to your profile to start the collection.');
      const me=members.find(m=>normalizeId(m.userId)===normalizeId(ApiClient.getCurrentUserId()));
      place.append(note);
      if(me) place.append(btn('My profile',()=>selectMember(me)));
      return;
    }
    const card=el('a','bc-pick'),dots=el('div','bc-dots');
    place.append(card,dots);
    let index=0,paused=false;
    function paint(i){
      index=i;
      const pick=picks[i];
      card.href='#/details?id='+pick.id;
      const caption=el('div','bc-caption'),faces=el('div','bc-faces');
      for(const m of pick.people.slice(0,4)){
        const img=memberPhoto(m,72);img.title=m.userName;faces.append(img);
      }
      faces.append(el('span','',pick.people.length===1?'A favorite of '+pick.people[0].userName:'Favorited by '+pick.people.length+' members'));
      caption.append(el('strong','',pick.name),faces);
      card.replaceChildren(landscape(pick.id),caption);
      Array.from(dots.children).forEach((d,n)=>d.setAttribute('aria-pressed',String(i===n)));
    }
    if(picks.length>1){
      picks.forEach((p,i)=>{
        const dot=btn('',()=>{paint(i)},'bc-dot');
        dot.setAttribute('aria-label','Show '+p.name);dots.append(dot);
      });
      let start;
      card.ontouchstart=e=>{start=e.touches[0].clientX};
      card.ontouchend=e=>{
        const dx=e.changedTouches[0].clientX-start;
        if(Math.abs(dx)>42){paint((index+(dx<0?1:-1)+picks.length)%picks.length)}
      };
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
        const pause=btn('Ⅱ',()=>{paused=!paused;pause.textContent=paused?'▶':'Ⅱ';pause.setAttribute('aria-label',paused?'Play picks':'Pause picks')},'bc-pause');
        pause.setAttribute('aria-label','Pause picks');place.append(pause);
        hubTimer=setInterval(()=>{
          if(!place.isConnected||activeView!=='community'){clearInterval(hubTimer);return}
          if(!paused&&!document.hidden&&!place.matches(':hover,:focus-within'))paint((index+1)%picks.length);
        },8500);
      }
    }
    paint(0);
  }

  function makeHub(){
    clearInterval(hubTimer);
    const root=el('div','bc-hub'),top=el('div','bc-top'),title=el('h1','','Community');
    title.append(el('span','','.'));
    const search=el('input');search.type='search';search.placeholder='Find a member';search.setAttribute('aria-label','Find a member');
    const searchBox=el('label','bc-search');searchBox.append(symbol('find'),search);
    top.append(title,searchBox);
    const rail=el('div','bc-rail'),empty=el('p','bc-note','No matching members');
    empty.hidden=true;
    const grid=el('div','bc-grid'),feed=el('section','bc-events'),picks=el('section','bc-picks');
    const browse=el('div','bc-browse');
    browse.append(rail);
    grid.append(feed,picks);root.append(top,browse,empty,grid);
    feedContainer.replaceChildren(root);
    const mine=members.findIndex(m=>normalizeId(m.userId)===normalizeId(ApiClient.getCurrentUserId()));
    if(mine>0)members.unshift(...members.splice(mine,1));
    const cards=members.map((m,i)=>{
      const tile=el('a','bc-tile');tile.href=profileUrl(m);
      tile.style.setProperty('--tone',m.tagColor||'#ffcf55');
      tile.style.setProperty('--hue',String((207+i*91)%360));
      tile.onclick=e=>{if(e.ctrlKey||e.metaKey||e.shiftKey)return;e.preventDefault();selectMember(m)};
      tile.append(memberPhoto(m,240),el('strong','',m.userName),createRewardBadge(m));
      rail.append(tile);return tile;
    });
    // Measure the actual scrollport, excluding its scrollbar and any fixed sidebar.
    const wrap=feedContainer.parentElement;
    const prev=btn('',()=>move(-1),'bc-arrow bc-prev'),next=btn('',()=>move(1),'bc-arrow bc-next');
    prev.setAttribute('aria-label','Previous members');next.setAttribute('aria-label','Next members');
    prev.hidden=next.hidden=true;
    browse.append(prev,next);
    function arrows(){
      const max=rail.scrollWidth-rail.clientWidth;
      prev.hidden=rail.scrollLeft<=3;
      next.hidden=max<=1 || rail.scrollLeft>=max-3;
    }
    function move(dir){
      const tile=cards.find(c=>!c.hidden);
      if(!tile)return;
      const step=tile.getBoundingClientRect().width+parseFloat(getComputedStyle(rail).columnGap);
      const count=Math.max(1,Math.floor(rail.clientWidth/step));
      rail.scrollBy({left:dir*step*count,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    }
    function sizeHub(){
      if(!root.isConnected||!wrap.clientWidth)return;
      let left=0,right=document.documentElement.clientWidth;
      for(let node=pageRoot.parentElement;node&&node!==document.body;node=node.parentElement){
        if(getComputedStyle(node).overflowX==='visible'&&!node.matches('.skinBody,.mainAnimatedPage'))continue;
        const x=node.getBoundingClientRect().left+node.clientLeft;
        left=Math.max(left,x);right=Math.min(right,x+node.clientWidth);
      }
      const origin=wrap.getBoundingClientRect().left+wrap.clientLeft+parseFloat(getComputedStyle(wrap).paddingLeft);
      if(right>left){
        feedContainer.style.setProperty('--bc-width',Math.floor(right-left)+'px');
        feedContainer.style.setProperty('--bc-shift',(left-origin)+'px');
      }
      arrows();
    }
    const sizes=new ResizeObserver(sizeHub);
    for(const node of [document.documentElement,wrap,rail,pageRoot.parentElement])sizes.observe(node);
    rail.addEventListener('scroll',arrows,{passive:true});
    window.addEventListener('resize',sizeHub);
    pageRoot.closest('.page')?.addEventListener('transitionend',sizeHub);
    sizeHub();
    function dispose(){
      sizes.disconnect();
      window.removeEventListener('resize',sizeHub);
      pageRoot.closest('.page')?.removeEventListener('transitionend',sizeHub);
    }
    search.oninput=()=>{
      const q=search.value.toLocaleLowerCase().trim();
      cards.forEach((card,i)=>card.hidden=!members[i].userName.toLocaleLowerCase().includes(q));
      empty.hidden=cards.some(card=>!card.hidden);rail.scrollLeft=0;arrows();
    };
    search.onkeydown=e=>{if(e.key==='Enter')cards.find(c=>!c.hidden)?.click()};
    rail.onwheel=e=>{
      if(!e.deltaX&&e.shiftKey&&rail.scrollWidth>rail.clientWidth){rail.scrollLeft+=e.deltaY;e.preventDefault()}
    };
    return {root,feed,picks,cards,dispose};
  }

  async function loadTiles(){
    const {picks,cards}=hubPage,serial=++hubRequest;
    const movies=new Map();
    let next=0,failed=0;
    async function worker(){
      while(next<members.length&&serial===hubRequest){
        const i=next++,m=members[i];
        try{
          const data=await ApiClient.ajax({type:'GET',url:ApiClient.getUrl('/BeeFlixProfiles/users/'+encodeURIComponent(m.userId)+'/showcase'),dataType:'json'});
          if(serial!==hubRequest)return;
          const fav=data.layout.includes('favorites')?data.favorites:[];
          const banner=data.banner||fav[0];
          cards[i].querySelector('.bc-art')?.remove();
          if(banner){
            const img=landscape(banner,data.banner?data.backdropIndex:0);
            applyBanner(img,data,banner);cards[i].prepend(img);
          }
          for(const id of new Set(fav)){
            if(!data.titles[id])continue;
            if(!movies.has(id))movies.set(id,{id,name:data.titles[id],people:[]});
            movies.get(id).people.push(m);
          }
        }catch{failed++}
      }
    }
    if(!picks.children.length)picks.append(el('h2','','Community Picks'),el('div','bc-skeleton'));
    await Promise.all(Array.from({length:Math.min(4,members.length)},worker));
    if(serial!==hubRequest||!picks.isConnected)return;
    const ranked=[...movies.values()].sort((a,b)=>b.people.length-a.people.length||a.name.localeCompare(b.name));
    const shared=ranked.filter(p=>p.people.length>1);
    if(!ranked.length&&failed)picks.replaceChildren(el('h2','','Community Picks'),el('p','bc-note','Picks unavailable. Refresh to retry.'));
    else showPicks(picks,(shared.length?shared:ranked).slice(0,6));
  }

  function renderCommunityFeed(){
    if(!hubPage?.root.isConnected)hubPage=makeHub();
    const heading=el('div','bc-heading'),filters=el('div','bc-tabs'),list=el('div','bc-list');
    const refresh=btn('↻',()=>loadCommunityFeed(false),'bc-refresh');
    refresh.disabled=activityState.loading;refresh.setAttribute('aria-label','Refresh community');
    heading.append(el('h2','','Recent Activity'),refresh,filters);
    const modes={All:'',Reviews:'Reviewed',Achievements:'AchievementUnlocked'};
    for(const key of Object.keys(modes)){
      const tab=btn(key,()=>{hubFilter=key;activityState.visibleCount=50;renderCommunityFeed();hubPage.feed.querySelector('[aria-pressed=true]').focus({preventScroll:true})},'bc-tab');
      tab.setAttribute('aria-pressed',String(hubFilter===key));filters.append(tab);
    }
    const items=activityState.items.filter(e=>!modes[hubFilter]||e.ActivityType===modes[hubFilter]);
    if(!items.length){
      if(activityState.loading)for(let n=0;n<3;n++)list.append(el('div','bc-skeleton'));
      else list.append(el('p','bc-note',hubFilter==='All'?'No recent activity yet.':'No recent '+hubFilter.toLowerCase()+'.'));
    }
    for(const entry of items.slice(0,activityState.visibleCount)){
      const row=buildActivityCard(entry);
      const person=activityMember(entry.UserId,entry.UserName);
      row.style.setProperty('--tone',person.tagColor||'#ffc94d');
      const visual=row.querySelector('.bf-activity-visual');
      if(entry.ActivityType==='AchievementUnlocked'){
        const type=String(entry.AchievementId||'').split('-')[0];
        const medal=el('i','v-medal');medal.dataset.type=type==='review'?'Reviews':type==='tv'?'TV':'Movies';
        medal.append(symbol(medal.dataset.type));visual.classList.add('v-award');visual.replaceChildren(medal);
      }else if(visual.querySelector('img')){
        const img=visual.querySelector('img'),fallback=img.src;
        img.onerror=()=>{img.onerror=()=>img.remove();img.src=fallback};
        if(!entry.Item?.SeriesName)img.src=art(entry.Item.Id,true);
      }
      const time=row.querySelector('time'),age=Math.floor((Date.now()-Number(entry.Timestamp))/60000);
      if(age>=0&&age<1440){time.title=time.textContent;time.textContent=age<1?'Just now':age<60?age+'m ago':Math.floor(age/60)+'h ago'}
      list.append(row);
    }
    if(items.length>activityState.visibleCount)list.append(btn('Show more',()=>{activityState.visibleCount+=50;renderCommunityFeed()}));
    hubPage.feed.replaceChildren(heading,list);
  }

  async function loadCommunityFeed(append) {
    // Feed refreshes must never take over the UI after a member profile is opened.
    if (activeView !== 'community' || activityState.loading) return;
    const requestId = ++activityRequestSequence;
    activityState.loading = true;
    setActiveView('community');
    status.textContent = append ? 'Loading older community activity…' : 'Loading recent community activity…';
    status.classList.remove('bf-error');
    renderCommunityFeed();
    loadTiles();
    try {
      const endpoint = ApiClient.getUrl(`/JellyfinEnhanced/activity?limit=200`);
      const [data, beeFlixActivity] = await Promise.all([
        ApiClient.ajax({ type: 'GET', url: endpoint, dataType: 'json' }),
        ApiClient.ajax({
          type: 'GET',
          url: ApiClient.getUrl('/BeeFlixProfiles/activity/achievements?limit=100'),
          dataType: 'json'
        }).catch(error => {
          console.warn('[BeeFlix Profiles] Achievement activity unavailable:', error);
          return { items: [] };
        })
      ]);
      if (requestId !== activityRequestSequence || activeView !== 'community') return;
      const enhancedItems = Array.isArray(data.items) ? data.items : [];
      const achievementItems = Array.isArray(beeFlixActivity.items) ? beeFlixActivity.items : [];
      const hidden = await prerollIds(enhancedItems.map(activityItemId));
      if (requestId !== activityRequestSequence || activeView !== 'community') return;
      const page = enhancedItems.filter(entry => !hidden.has(activityItemId(entry))).concat(achievementItems)
        .sort((a, b) => Number(b.Timestamp || 0) - Number(a.Timestamp || 0))
        .slice(0, 200);
      activityState = {
        items: append ? activityState.items.concat(page) : page,
        visibleCount: append ? activityState.visibleCount : 50,
        total: page.length,
        loading: false
      };
      renderCommunityFeed();
      status.textContent = activityState.items.length
        ? `Showing ${Math.min(activityState.visibleCount, activityState.items.length)} of ${activityState.items.length} available recent events${activityState.items.length === 200 ? ' (Enhanced API limit)' : ''}.`
        : 'No community activity is available yet.';
    } catch (error) {
      if (requestId !== activityRequestSequence || activeView !== 'community') return;
      activityState.loading = false;
      const reason = await describeApiError(error);
      if (requestId !== activityRequestSequence || activeView !== 'community') return;
      renderCommunityFeed();
      const message = /404/.test(reason)
        ? 'Jellyfin Enhanced Activity Feed is disabled or unavailable. An administrator needs to enable Activity Feed in Jellyfin Enhanced settings.'
        : `Could not load community activity: ${reason}`;
      status.textContent = message;
      status.classList.add('bf-error');
      const hint = document.createElement('p');
      hint.className = 'bf-muted bf-feed-hint';
      hint.textContent = 'BeeFlix uses Enhanced for historical watch and review events. It does not access live streams.';
      hubPage.feed.querySelector('.bc-list').replaceChildren(el('p','bc-note',message));
    }
  }

  function showCommunity() {
    selectedMember = null;
    profileRequestSequence += 1; // ignore a profile response that finishes after leaving it
    selectedName.textContent = 'Browse members';
    selectedAvatar.hidden = true;
    updateProfileUrl(null);
    activityState.loading = false;
    setActiveView('community');
    loadCommunityFeed(false);
    const restore=returnPosition;
    returnPosition=null;
    if(restore)requestAnimationFrame(()=>{
      if(activeView!=='community'||!hubPage)return;
      hubPage.root.querySelector('.bc-rail').scrollLeft=restore.rail;
      for(const [node,y] of restore.positions)node.scrollTop=y;
    });
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const temporary = document.createElement('textarea');
        temporary.value = text;
        temporary.setAttribute('readonly', '');
        temporary.style.position = 'fixed';
        temporary.style.opacity = '0';
        document.body.appendChild(temporary);
        temporary.select();
        const success = document.execCommand('copy');
        temporary.remove();
        if (!success) throw new Error('Clipboard copy was blocked by this browser.');
      }
      status.textContent = 'Profile link copied. Anyone signed in to BeeFlix who is allowed to view this member can open it.';
      status.classList.remove('bf-error');
    } catch (error) {
      status.textContent = 'Could not copy automatically. You can copy this profile URL from the address bar: ' + text;
      status.classList.add('bf-error');
    }
  }

  function renderAchievementsPage(member, achievementData) {
    const page = document.createElement('section');
    page.className = 'bf-card bf-achievements-full-page';
    const heading = document.createElement('div');
    heading.className = 'bf-section-heading';
    const title = document.createElement('h2');
    title.textContent = member.userName + ' · Achievements';
    heading.append(title);
    const summary = document.createElement('p');
    summary.className = 'bf-muted';
    summary.textContent = achievementData
      ? `${(achievementData.achievements || []).filter(item => item.unlocked).length} of ${(achievementData.achievements || []).length} achievements unlocked · ${achievementData.movieCount || 0} movies watched · ${achievementData.watchedSeriesCount || 0} series watched`
      : 'Achievement data is unavailable.';
    const grid = document.createElement('div');
    grid.className = 'bf-achievement-grid';
    const achievements = Array.isArray(achievementData?.achievements) ? achievementData.achievements : [];
    achievements.forEach(item => {
      const card = document.createElement('article');
      card.className = 'bf-achievement' + (item.unlocked ? ' is-unlocked' : ' is-locked');
      const icon = document.createElement('span');
      icon.className = 'bf-achievement-icon';
      icon.textContent = item.unlocked ? '🏅' : '🔒';
      icon.setAttribute('aria-hidden', 'true');
      const copy = document.createElement('div');
      copy.className = 'bf-achievement-copy';
      const name = document.createElement('h3');
      name.textContent = item.name || 'Achievement';
      const description = document.createElement('p');
      description.textContent = item.description || '';
      const track = document.createElement('div');
      track.className = 'bf-achievement-track';
      const fill = document.createElement('span');
      fill.style.width = `${Math.round(Math.max(0, Math.min(1, Number(item.progress) || 0)) * 100)}%`;
      track.appendChild(fill);
      const progress = document.createElement('small');
      progress.className = 'bf-muted';
      progress.textContent = item.unlocked
        ? (item.retroactive ? 'Earned from existing library history' : 'Unlocked')
        : `${Number(item.currentCount) || 0} / ${Number(item.threshold) || 0}`;
      copy.append(name, description, track, progress);
      card.append(icon, copy);
      grid.appendChild(card);
    });
    if (!achievements.length) {
      const empty = document.createElement('p');
      empty.className = 'bf-muted';
      empty.textContent = achievementData ? 'No achievements are available yet.' : 'Achievement data could not be loaded.';
      grid.appendChild(empty);
    }
    const rewardsSection = document.createElement('section');
    rewardsSection.className = 'bf-rewards-section';
    const rewardsHeading = document.createElement('div');
    rewardsHeading.className = 'bf-section-heading';
    const rewardsTitle = document.createElement('h2');
    rewardsTitle.textContent = 'Rewards';
    rewardsHeading.appendChild(rewardsTitle);
    const rewardsGrid = document.createElement('div');
    rewardsGrid.className = 'bf-rewards-grid';
    const rewardsLoading = document.createElement('p');
    rewardsLoading.className = 'bf-muted';
    rewardsLoading.textContent = 'Loading reward titles…';
    rewardsGrid.appendChild(rewardsLoading);
    rewardsSection.append(rewardsHeading, rewardsGrid);
    page.append(heading, summary, grid, rewardsSection);
    ApiClient.ajax({ type: 'GET', url: ApiClient.getUrl('/BeeFlixProfiles/users/' + encodeURIComponent(member.userId) + '/rewards'), dataType: 'json' })
      .then(data => {
        rewardsGrid.replaceChildren();
        (data.rewards || []).forEach(reward => {
          const card = document.createElement('article');
          card.className = 'bf-reward-card' + (reward.unlocked ? ' is-unlocked' : ' is-locked');
          const badge = document.createElement('span');
          badge.className = 'bf-member-tag';
          badge.textContent = reward.name;
          badge.style.setProperty('--bf-member-tag-color', reward.color || '#F2C94C');
          const detail = document.createElement('p');
          detail.textContent = reward.unlocked ? (reward.description || 'Unlocked') : 'Unlock by earning: ' + (achievements.find(item => item.id === reward.achievementId)?.name || 'the associated achievement');
          const statusLabel = document.createElement('small');
          statusLabel.textContent = reward.unlocked ? (reward.equipped ? 'Currently equipped' : 'Unlocked') : 'Locked';
          card.append(badge, detail, statusLabel);
          rewardsGrid.appendChild(card);
        });
      })
      .catch(() => { rewardsGrid.textContent = 'Reward information is currently unavailable.'; });
    profileContainer.replaceChildren(page);
    revealProfileContainer();
    setActiveView('achievements');
  }

  async function resolveHeroBackdropIds(member, profileActivity, reviews) {
    const ids = [
      ...profileActivity.map(entry => entry.Item?.Id || ''),
      ...reviews.map(review => review.jellyfinItemId || '')
    ];
    // Pull a much wider sample of this member's actually played library items.
    // The activity feed is event-limited and can otherwise over-represent a few
    // recently watched series.
    try {
      const library = await ApiClient.ajax({
        type: 'GET',
        url: ApiClient.getUrl('/Users/' + encodeURIComponent(member.userId) +
          '/Items?Recursive=true&IncludeItemTypes=Movie,Series&Filters=IsPlayed&SortBy=DatePlayed&SortOrder=Descending&Limit=120&Fields=DatePlayed'),
        dataType: 'json'
      });
      (library.Items || []).forEach(item => ids.push(item.Id || ''));
    } catch (error) {
      console.debug('[BeeFlix Profiles] Played-library artwork pool unavailable; using activity and review history:', error);
    }
    const hidden = await prerollIds(ids);
    const candidates = [...new Set(ids.map(normalizeId).filter(id => /^[0-9a-f]{32}$/.test(id) && !hidden.has(id)))];
    // Shuffle the complete candidate pool on every profile enrichment.
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const resolved = [];
    for (const id of candidates) {
      try {
        const item = await ApiClient.ajax({
          type: 'GET',
          url: ApiClient.getUrl('/Items/' + encodeURIComponent(id) + '?Fields=SeriesId,ParentId,Type'),
          dataType: 'json'
        });
        const type = String(item.Type || '').toLowerCase();
        const backdropId = type === 'episode'
          ? (item.SeriesId || '')
          : (type === 'movie' || type === 'series' ? item.Id : (item.SeriesId || item.Id));
        if (/^[0-9a-f]{32}$/i.test(String(backdropId)) && !resolved.includes(backdropId)) {
          resolved.push(backdropId);
          if (resolved.length === 5) break;
        }
      } catch (error) {
        console.debug('[BeeFlix Profiles] Could not resolve a watched title for hero artwork:', id, error);
      }
    }
    return resolved;
  }

  function el(tag, cls='', text='') {
    const n=document.createElement(tag);
    n.className=cls; n.textContent=text; return n;
  }
  function btn(label,fn,cls='v-btn') {
    const b=el('button',cls,label); b.type='button'; b.onclick=fn; return b;
  }
  function sheet(title) {
    const box=el('dialog','bf2-sheet');
    const top=el('div','v-row');
    top.append(el('h2','',title),btn('Close',()=>box.close()));
    box.append(top);
    document.body.append(box);
    const leave=()=>box.close();
    window.addEventListener('hashchange',leave);
    box.onclose=()=>{window.removeEventListener('hashchange',leave);box.remove()};
    box.showModal();return box;
  }
  function symbol(kind){
    const n=el('span','v-symbol');
    n.setAttribute('aria-hidden','true');
    const icons={
      share:'<path d="M12 15V2m-5 5 5-5 5 5M7 10H4v12h16V10h-3"/>',
      find:'<circle cx="9" cy="7" r="4"/><path d="M2 21v-2c0-4 4-6 8-6M19 19l4 4"/><circle cx="16" cy="16" r="4"/>',
      TV:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M8 1l4 4 4-4M8 22h8"/>',
      Reviews:'<path fill="currentColor" d="m12 2 3 6.5 7 1-5 5 1 7-6-3.5-6 3.5 1-7-5-5 7-1z"/>',
      Movies:'<circle cx="12" cy="12" r="10"/><circle cx="12" cy="7" r="2"/><circle cx="12" cy="17" r="2"/><circle cx="7" cy="12" r="2"/><circle cx="17" cy="12" r="2"/>'
    };
    n.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons[kind]+'</svg>';
    return n;
  }
  function findMember(){
    const box=sheet('Find member'),input=el('input'),list=el('div');
    input.type='search'; input.placeholder='Search members';input.setAttribute('aria-label','Search members');
    input.oninput=()=>{
      list.replaceChildren();
      for(const m of members.filter(m=>m.userName.toLowerCase().includes(input.value.trim().toLowerCase()))){
        const b=btn('',()=>{box.close();selectMember(m);},'v-person');
        const img=el('img');img.src=avatarUrl(m.userId,80);img.alt='';useFallbackAvatar(img,m.userName);
        const tag=el('small','',m.tag);tag.style.color=m.tagColor;
        b.append(img,el('strong','',m.userName),tag);list.append(b);
      }
      if(!list.children.length)list.textContent='No members found';
    };
    box.append(input,list,btn('Community activity',()=>{box.close();showCommunity()}));
    input.oninput();input.focus();
  }
  const widgetNames={favorites:'All-Time Favorites',taste:'Taste Profile',awards:'Featured Achievements'};
  function art(id,wide=false,index=0){
    return ApiClient.getUrl('/Items/'+encodeURIComponent(id)+'/Images/'+(wide?'Backdrop/'+index+'?maxWidth=2400':'Primary?maxWidth=480')+'&quality=90');
  }
  function tasteChart(values) {
    const panel=el('section','v-taste v-glass'),top=el('div','v-row');
    top.append(el('h2','','Taste Profile'),btn('ⓘ',()=>{
      const box=sheet('Taste Profile');
      box.append(el('p','','Top genres from watched movies and series. Each title contributes once per genre. The most common genre sets the outer edge.'));
      for (const g of values) box.append(el('p','',g.name+' · '+g.count));
    },'v-info'));
    top.lastChild.setAttribute('aria-label','How taste is calculated');
    panel.append(top);
    if(!values.length){panel.append(el('p','v-note','Watch a movie or series to start your taste profile.'));return panel;}
    const max=values[0].count;
    if(values.length<3){
      for(const g of values){const meter=el('meter');meter.max=max;meter.value=g.count;panel.append(el('span','',g.name+' · '+g.count),meter)}
      return panel;
    }
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 360 242');svg.setAttribute('role','img');
    svg.setAttribute('aria-label',values.map(g=>g.name+' '+g.count).join(', '));
    const point=(i,r)=>[180+r*Math.sin(i*2*Math.PI/values.length),121-r*Math.cos(i*2*Math.PI/values.length)];
    const draw=(type,attr)=>{const n=document.createElementNS(svg.namespaceURI,type);for(const [k,v] of Object.entries(attr))n.setAttribute(k,v);svg.append(n);return n};
    const poly=fn=>values.map((g,i)=>point(i,fn(g)).join(',')).join(' ');
    for(let r=18;r<=90;r+=18)draw('polygon',{points:poly(()=>r),stroke:'#ffffff35',fill:'none'});
    values.forEach((g,i)=>{
      const [x,y]=point(i,90);draw('line',{x1:180,y1:121,x2:x,y2:y,stroke:'#ffffff33'});
      const [a,b]=point(i,108);
      const t=draw('text',{x:a,y:b+4,'text-anchor':'middle',fill:'white','font-size':13});
      t.textContent=g.name.length>16?g.name.slice(0,14)+'…':g.name;
      if(t.textContent.length>12){t.setAttribute('textLength','126');t.setAttribute('lengthAdjust','spacingAndGlyphs')}
    });
    draw('polygon',{points:poly(g=>90*g.count/max),fill:'var(--v-accent)','fill-opacity':.26,stroke:'var(--v-accent)','stroke-width':1.8,style:'filter:drop-shadow(0 0 6px var(--v-accent))'});
    values.forEach((g,i)=>{const [cx,cy]=point(i,90*g.count/max);draw('circle',{cx,cy,r:3.6,fill:'var(--v-accent)',stroke:'white','stroke-width':.8})});
    panel.append(svg);return panel;
  }

  function bannerURL(s,size='original'){
    const path=s.bannerPath||'';
    return s.banner&&/^\/[\w-]{1,96}\.(jpg|png|webp)$/.test(path)?'https://image.tmdb.org/t/p/'+size+path:'';
  }
  function position(s){return (s.focus??50)+'% '+(s.focusY??50)+'%'}
  function applyBanner(image,s,id){
    const local=art(id,true,s.banner?s.backdropIndex||0:0);
    const urls=[bannerURL(s),local,art(id)].filter(Boolean);
    image.style.objectPosition=position(s);
    image.referrerPolicy='no-referrer';
    image.onerror=()=>{if(urls.length)image.src=urls.shift();else image.remove()};
    image.src=urls.shift();
  }
  function bannerPicker(box,s,input,refresh,member){
    const panel=el('section','bf-picker22'),title=el('h3'),grid=el('div','bf-grid22');
    const preview=el('div','bf-previews22'),wide=el('img'),phone=el('img'),status=el('p');
    status.setAttribute('role','status');
    const css=el('style');
    css.textContent=`
    .bf-picker22{min-width:0;margin:12px 0}
    .bf-picker22 .bf-previews22{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,1fr);align-items:center;gap:10px}
    .bf-picker22 .bf-previews22 img,.bf-picker22 .bf-grid22 img{display:block;width:100%;height:auto;object-fit:cover;border-radius:11px;aspect-ratio:16/9}
    .bf-picker22 .bf-previews22 img{aspect-ratio:3/1}
    .bf-picker22 .bf-previews22 button:last-child img{aspect-ratio:4/5}
    .bf-picker22 .bf-grid22{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(132px,45%),1fr));gap:9px;max-height:35vh;overflow:auto;padding:5px}
    .bf-picker22 button.bf-thumb22{display:block;border:0;background:#151d2b;min-width:0;color:#fff;font:500 13px system-ui;cursor:pointer;padding:3px;border-radius:14px}
    .bf-picker22 button.bf-thumb22[aria-pressed=true]{outline:3px solid #ffd15b}
    .bf-picker22 button.bf-thumb22:focus-visible{outline:3px solid #84dcff}
    .bf-picker22 p{font-size:14px;color:#cdd8e8}
    dialog.bf2-sheet.bf-full22{width:96vw;max-width:1600px}
    .bf-full22 img{width:100%;max-height:78dvh;object-fit:contain}
    `;
    function source(){return bannerURL(s)||art(s.banner,true,s.backdropIndex||0)}
    for(const [img,label] of [[wide,'Desktop'],[phone,'Mobile']]){
      const b=btn('',()=>{
        const dialog=sheet(s.titles[s.banner]||'Banner'),full=el('img');
        dialog.classList.add('bf-full22');full.alt='Full image';full.referrerPolicy='no-referrer';
        full.src=source();dialog.append(full);
      },'bf-thumb22');
      img.alt='';img.referrerPolicy='no-referrer';
      b.append(img,el('span','',label));preview.append(b);
    }
    const reset=btn('Use automatic backdrop',()=>{s.banner='';s.bannerPath='';s.backdropIndex=0;refresh()});
    panel.append(css,title,preview,status,grid,el('small','','Images from your library and TMDB · Tap a preview to enlarge'),reset);
    box.append(panel);
    function range(name,key){
      const slider=input('range',name,s[key]??50,v=>{s[key]=Number(v);align()});
      slider.min=0;slider.max=100;slider.step=1;
      panel.insertBefore(slider.parentNode,status);return slider;
    }
    const x=range('Horizontal position','focus'),y=range('Vertical position','focusY');
    function align(){wide.style.objectPosition=phone.style.objectPosition=position(s)}
    let serial=0,last=null;
    function mark(){
      for(const b of grid.children)b.setAttribute('aria-pressed',String(b.dataset.key===(s.bannerPath||String(s.backdropIndex||0))));
    }
    function render(){
      panel.hidden=!s.banner;
      if(!s.banner){last=null;serial++;return}
      const url=source();align();
      for(const image of [wide,phone])if(image.getAttribute('src')!==url)image.src=url;
      mark();
      if(last===s.banner)return;
      last=s.banner;const id=last,request=++serial;
      title.textContent=s.titles[id]||'Choose a banner';
      grid.replaceChildren();status.textContent='Loading artwork…';
      const get=path=>ApiClient.ajax({type:'GET',url:ApiClient.getUrl(path),dataType:'json'});
      Promise.allSettled([get('/Users/'+encodeURIComponent(member.userId)+'/Items/'+id),get('/BeeFlixProfiles/backdrops/'+id)]).then(([local,remote])=>{
        if(request!==serial||!box.isConnected)return;
        function choice(path,index,label,url){
          const b=btn('',()=>{
            s.bannerPath=path;s.backdropIndex=index;render();
          },'bf-thumb22');
          b.dataset.key=path||String(index);b.setAttribute('aria-label',label);
          const image=el('img');image.alt='';image.loading='lazy';image.referrerPolicy='no-referrer';
          image.onerror=()=>{b.disabled=true;b.textContent='Unavailable'};
          image.src=url;b.append(image);grid.append(b);
        }
        const n=Math.min(1000,local.value?.BackdropImageTags?.length||0);
        for(let i=0;i<n;i++)choice('',i,'Library '+(i+1),art(id,true,i).replace("maxWidth=2400","maxWidth=480"));
        const paths=remote.value?.paths||[];
        paths.forEach((path,i)=>choice(path,0,'TMDB '+(i+1),bannerURL({banner:id,bannerPath:path},'w300')));
        status.textContent=n+' library · '+paths.length+' TMDB'+(remote.status==='rejected'?' · TMDB unavailable':remote.value?.configured===false?' · Add a TMDB key in Profiles settings':!paths.length?' · No matching TMDB artwork':'');
        mark();
      });
    }
    return {render,show(){panel.scrollIntoView({block:'start'})}};
  }
  function showcaseEditor(member,settings,achievements){
    const box=sheet('Edit Profile');
    const s=JSON.parse(JSON.stringify(settings));
    const input=(type,label,val,change)=>{
      const l=el('label','',label),i=el('input');i.type=type;i.value=val;i.oninput=()=>change(i.value);l.append(i);box.append(l);return i;
    };
    const feedback=el('p','v-feedback');
    feedback.setAttribute('role','status');
    box.append(btn('Change member label',()=>{box.close();openEditProfile(member)}));
    input('text','Bio',s.bio,v=>s.bio=v).maxLength=160;
    input('color','Accent color',s.accent,v=>s.accent=v);
    box.append(el('h3','','Banner & favorites'));
    const chosen=el('div'),results=el('div','v-results');
    const picker=bannerPicker(box,s,input,refresh,member);
    function ordered(target,ids,title,remove){
      target.replaceChildren();
      ids.forEach((id,i)=>{
        const line=el('div','v-row');
        const move=delta=>{const other=i+delta;[ids[i],ids[other]]=[ids[other],ids[i]];refresh()};
        line.append(el('strong','',title(id)));
        for(const dir of [-1,1]){
          const b=btn(dir===-1?'↑':'↓',()=>move(dir)); b.disabled=!ids[i+dir];b.setAttribute('aria-label','Move '+title(id)+(dir<0?' up':' down'));line.append(b);
        }
        const x=btn('×',()=>{ids.splice(i,1);refresh()});x.setAttribute('aria-label',remove+' '+title(id));line.append(x);target.append(line);
      });
    }
    const count=el('p');
    box.append(count,chosen);
    let timer,seq=0;
    const search=input('search','Search your library','',q=>{
      clearTimeout(timer);const request=++seq;results.replaceChildren();
      if(!q.trim())return;
      timer=setTimeout(async()=>{
        try{
          const r=await ApiClient.getItems(ApiClient.getCurrentUserId(),{Recursive:true,SearchTerm:q.trim(),IncludeItemTypes:'Movie,Series',Limit:24});
          if(request!==seq||!box.isConnected)return;
          const hidden=await prerollIds(r.Items.map(m=>m.Id));
          if(request!==seq)return;
          for(const m of r.Items){
            const id=normalizeId(m.Id);if(hidden.has(id))continue;
            const row=el('div','v-row'),img=el('img');img.src=art(id);img.alt='';img.loading='lazy';
            row.append(img,el('strong','',m.Name+(m.ProductionYear?' ('+m.ProductionYear+')':'')),
              btn('Banner',()=>{if(s.banner!==id){s.banner=id;s.bannerPath='';s.backdropIndex=0} s.titles[id]=m.Name;refresh();picker.show()}),
              btn('+ Fav',()=>{
                if(s.favorites.includes(id))return;
                if(s.favorites.length>=5){count.textContent='Remove a favorite to add another.';count.scrollIntoView({block:'nearest'});return}
                s.favorites.push(id);s.titles[id]=m.Name;refresh();
              }));
            results.append(row);
          }
          if(!results.children.length) results.textContent='No matches';
        }catch{if(request===seq) results.textContent='Search unavailable. Try again.'}
      },260);
    });
    search.placeholder='Movie, series or anime';
    const pins=el('div'),layout=el('div'),hidden=el('div'),pin=el('select');
    pin.setAttribute('aria-label','Pin an earned achievement');
    box.append(results,el('h3','','Featured achievements'),el('small','','Pin up to three. Leave empty for your latest unlocks.'),pins,pin,el('h3','','Showcase order'),layout,hidden);
    pin.onchange=()=>{if(pin.value&&s.pins.length<3)s.pins.push(pin.value);refresh()};
    function refresh(){
      picker.render();
      count.textContent='Favorites · '+s.favorites.length+' / 5';
      ordered(chosen,s.favorites,id=>s.titles[id],'Remove');
      ordered(pins,s.pins,id=>achievements.find(a=>a.id===id)?.name||'Unavailable','Unpin');
      pin.replaceChildren(new Option('Choose an earned achievement',''));
      achievements.filter(a=>a.unlocked&&!s.pins.includes(a.id)).forEach(a=>pin.add(new Option(a.name,a.id)));
      pin.disabled=s.pins.length>=3||pin.options.length===1;
      ordered(layout,s.layout,id=>widgetNames[id],'Hide');
      hidden.replaceChildren();
      for(const key of Object.keys(widgetNames))if(!s.layout.includes(key))hidden.append(btn('+ '+widgetNames[key],()=>{s.layout.push(key);refresh()}));
    }
    refresh();
    const save=btn('Save profile',async()=>{
      save.disabled=true;feedback.textContent='Saving…';
      try{
        const {titles,...body}=s;
        const guid=id=>id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
        body.favorites=s.favorites.map(guid);
        await ApiClient.ajax({type:'POST',url:ApiClient.getUrl('/BeeFlixProfiles/showcase'),contentType:'application/json',dataType:'json',
          data:JSON.stringify({...body,banner:guid(s.banner)||'00000000-0000-0000-0000-000000000000'})});
        box.close();if(selectedMember===member)loadProfile(member,false);
      }catch{feedback.textContent='Could not save. Check that your selections are still available.';save.disabled=false}
    },'v-btn v-gold');
    box.append(feedback,save);
  }

  function renderProfile(member, stats, reviews, total, isLoadingMore, achievementData, profileActivity = [], heroBackdropIds = []) {
    const profileSearchbar=appSearch;
    const settings=achievementData?.showcase;
    const s=settings||{bio:'',accent:'#83E6FF',banner:'',favorites:[],pins:[],layout:Object.keys(widgetNames),focus:50,titles:{}};
    const mine=normalizeId(ApiClient.getCurrentUserId())===normalizeId(member.userId);
    const section=el('section','v-home');
    section.style.setProperty('--v-accent',s.accent);
    const hero=el('div','v-hero');
    const banner=s.banner||s.favorites[0]||heroBackdropIds[0];
    if(banner){
      const bg=el('img','v-bg');bg.alt='';applyBanner(bg,s,banner);hero.append(bg);
    }
    const avatar=el('img','v-portrait');avatar.alt='';avatar.src=avatarUrl(member.userId,360);useFallbackAvatar(avatar,member.userName);
    hero.append(avatar,el('h1','',member.userName),createRewardBadge(member));
    if(s.bio)hero.append(el('p','v-bio',s.bio));
    const actions=el('div','v-actions');
    const edit=()=>settings?showcaseEditor(member,s,achievementData.achievements||[]):openEditProfile(member);
    if(mine)actions.append(btn('Edit Profile',edit));
    const share=btn('Share Profile',()=>copyText(profileUrl(member)),'v-btn v-gold');
    share.prepend(symbol('share'));
    const finder=btn('Find member',findMember,'v-btn v-find');
    finder.prepend(symbol('find'));
    finder.setAttribute('aria-label','Find member');finder.title='Find member';actions.append(share,finder);hero.append(actions);
    const statGrid=el('div','v-stats');
    for(const [k,v] of [['Movies',achievementData?.movieCount],['Series',achievementData?.watchedSeriesCount],['Reviews',stats?.reviewCount??total],['Avg rating',stats?.averageRating==null?'—':Number(stats.averageRating).toFixed(1)]]){
      const cell=el('div');cell.append(el('b','',String(v??'—')),el('span','',k));statGrid.append(cell);
    }
    hero.append(statGrid);section.append(hero);
    const widgets=el('div','v-widgets');
    const achievements=achievementData?.achievements||[];
    const earned=achievements.filter(a=>a.unlocked).sort((a,b)=>String(b.unlockedAt).localeCompare(String(a.unlockedAt)));
    const featured=s.pins.length?s.pins.map(id=>earned.find(a=>a.id===id)).filter(Boolean):earned.slice(0,3);
    for(const key of s.layout){
      if(key==='favorites'){
        if(!s.favorites.length&&!mine)continue;
        const fav=el('section','v-favorites'),heading=el('h2','','All-Time Favorites');
        heading.prepend(el('span','v-star','★ '));fav.append(heading);
        const strip=el('div','v-strip');
        for(const id of s.favorites){
          const a=el('a','v-film');a.href='#/details?id='+id;a.title=s.titles[id];
          const poster=el('img');poster.alt=s.titles[id];poster.src=art(id);
          poster.onerror=()=>a.replaceChildren(el('span','',s.titles[id]));
          a.append(poster);strip.append(a);
        }
        if(mine&&s.favorites.length<5){
          const add=btn(s.favorites.length?'＋':'＋ Choose favorites',edit,'v-add');
          add.setAttribute('aria-label','Add favorites');strip.append(add);
        }
        fav.append(strip);widgets.append(fav);
      }else if(key==='taste')widgets.append(tasteChart(achievementData?.taste||[]));
      else if(key==='awards'&&featured.length){
        const strip=btn('',()=>renderAchievementsPage(member,achievementData),'v-awards v-glass');
        strip.append(el('h2','','Featured Achievements'));
        for(const item of featured){
          const award=el('span','v-award'),medal=el('i','v-medal');medal.append(symbol(item.category));
          medal.dataset.type=item.category;award.title=item.description;
          award.append(medal,el('strong','',item.name));strip.append(award);
        }
        widgets.append(strip);
      }
    }
    if(widgets.children.length)section.append(widgets);

    const achievementSection = document.createElement('section');
    achievementSection.className = 'bf-card bf-achievements-card';
    achievementSection.id = 'bf-achievements';
    const achievementHeading = document.createElement('div');
    achievementHeading.className = 'bf-section-heading';
    const achievementTitle = document.createElement('h2');
    achievementTitle.textContent = 'Achievements';
    const achievementCounts = document.createElement('span');
    achievementCounts.className = 'bf-muted';
    achievementCounts.textContent = achievementData
      ? `${achievements.filter(item => item.unlocked).length} / ${achievements.length} unlocked`
      : 'Viewing milestones';
    achievementHeading.append(achievementTitle, achievementCounts);
    achievementSection.appendChild(achievementHeading);

    const achievementPreview = document.createElement('div');
    achievementPreview.className = 'bf-achievement-preview';
    const recentUnlocks = achievements.filter(item => item.unlocked)
      .sort((a, b) => String(b.unlockedAt || '').localeCompare(String(a.unlockedAt || '')))
      .slice(0, 3);
    const almostThere = achievements.filter(item => !item.unlocked && Number(item.progress) > 0)
      .sort((a, b) => Number(b.progress || 0) - Number(a.progress || 0))
      .slice(0, 2);
    const addAchievementPreview = (item, locked) => {
      const row = document.createElement('div');
      row.className = 'bf-achievement-preview-row' + (locked ? ' is-locked' : ' is-unlocked');
      const icon = document.createElement('span');
      icon.className = 'bf-achievement-icon';
      icon.textContent = locked ? '🔒' : '🏅';
      const copy = document.createElement('div');
      copy.className = 'bf-achievement-copy';
      const name = document.createElement('strong');
      name.textContent = item.name || 'Achievement';
      const detail = document.createElement('small');
      detail.className = 'bf-muted';
      const progressValue = Math.max(0, Math.min(100, Math.round((Number(item.progress) || (item.unlocked ? 1 : 0)) * 100)));
      detail.textContent = locked
        ? `${Number(item.currentCount) || 0} / ${Number(item.threshold) || 0} · ${progressValue}%`
        : (item.retroactive ? 'Earned from existing library history' : 'Recently unlocked');
      const track = document.createElement('div');
      track.className = 'bf-achievement-mini-track';
      track.setAttribute('role', 'progressbar');
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', '100');
      track.setAttribute('aria-valuenow', String(progressValue));
      const fill = document.createElement('span');
      fill.style.width = progressValue + '%';
      track.appendChild(fill);
      copy.append(name, detail, track);
      row.append(icon, copy);
      achievementPreview.appendChild(row);
    };
    recentUnlocks.forEach(item => addAchievementPreview(item, false));
    almostThere.forEach(item => addAchievementPreview(item, true));
    if (!recentUnlocks.length && !almostThere.length) {
      const emptyAchievements = document.createElement('p');
      emptyAchievements.className = 'bf-muted';
      emptyAchievements.textContent = achievementData
        ? 'No recent unlocks yet. Your next milestone is waiting.'
        : 'Achievement data is unavailable.';
      achievementPreview.appendChild(emptyAchievements);
    }
    achievementSection.appendChild(achievementPreview);
    const achievementOpen = document.createElement('button');
    achievementOpen.type = 'button';
    achievementOpen.className = 'bf-achievements-view-all';
    achievementOpen.textContent = 'View all achievements →';
    achievementOpen.addEventListener('click', () => renderAchievementsPage(member, achievementData));
    achievementSection.appendChild(achievementOpen);

    const activitySection = document.createElement('section');
    activitySection.className = 'bf-card bf-profile-activity';
    const activityHeading = document.createElement('div');
    activityHeading.className = 'bf-section-heading';
    const activityTitle = document.createElement('h2');
    activityTitle.textContent = 'Recent activity';
    const activityCount = document.createElement('span');
    activityCount.className = 'bf-muted';
    activityCount.textContent = profileActivity.length ? `${profileActivity.length} events` : '';
    activityHeading.append(activityTitle, activityCount);
    const activityList = document.createElement('div');
    activityList.className = 'bf-activity-list';
    const activityVisibleCount = 2;
    if (profileActivity.length) {
      profileActivity.slice(0, activityVisibleCount).forEach(entry => activityList.appendChild(buildActivityCard(entry)));
    } else {
      const emptyActivity = document.createElement('p');
      emptyActivity.className = 'bf-muted';
      emptyActivity.textContent = 'No recent activity recorded for this member.';
      activityList.appendChild(emptyActivity);
    }
    activitySection.append(activityHeading, activityList);
    if (profileActivity.length > activityVisibleCount) {
      const showMore = document.createElement('button');
      showMore.type = 'button';
      showMore.className = 'bf-inline-link bf-activity-show-more';
      showMore.textContent = `Show more (${profileActivity.length - activityVisibleCount})`;
      showMore.addEventListener('click', () => {
        const expanded = activityList.dataset.expanded === 'true';
        activityList.dataset.expanded = String(!expanded);
        activityList.replaceChildren();
        profileActivity.slice(0, expanded ? activityVisibleCount : profileActivity.length)
          .forEach(entry => activityList.appendChild(buildActivityCard(entry)));
        showMore.textContent = expanded ? `Show more (${profileActivity.length - activityVisibleCount})` : 'Show less ↑';
      });
      activitySection.appendChild(showMore);
    }

    const history = document.createElement('section');
    history.className = 'bf-card bf-history-card';
    const historyHeader = document.createElement('div');
    historyHeader.className = 'bf-section-heading';
    const heading = document.createElement('h2');
    heading.textContent = 'Reviews and ratings';
    const counter = document.createElement('span');
    counter.className = 'bf-muted';
    counter.textContent = `${reviews.length} of ${total}`;
    historyHeader.append(heading, counter);
    const reviewsList = document.createElement('div');
    reviewsList.className = 'bf-reviews-list';

    if (reviews.length) {
      reviews.forEach(review => reviewsList.appendChild(buildReviewCard(review, member)));
    } else {
      const empty = document.createElement('p');
      empty.className = 'bf-muted';
      empty.textContent = 'No visible reviews yet. This member has not written any reviews that are available to you.';
      reviewsList.appendChild(empty);
    }

    history.append(historyHeader, reviewsList);
    if (reviews.length < total) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'raised emby-button bf-load-more';
      more.disabled = isLoadingMore;
      more.textContent = isLoadingMore ? 'Loading more reviews…' : 'Load more reviews';
      more.addEventListener('click', () => loadProfile(member, true));
      history.appendChild(more);
    }
    const overview = document.createElement('div');
    overview.className = 'bf-profile-overview';
    const mainColumn = document.createElement('div');
    mainColumn.className = 'bf-profile-main';
    const sideColumn = document.createElement('aside');
    sideColumn.className = 'bf-profile-sidebar';
    mainColumn.append(activitySection, history);
    sideColumn.appendChild(achievementSection);
    overview.append(mainColumn, sideColumn);
    profileContainer.replaceChildren(section, overview);
    if (memberPicker && memberPicker.parentElement !== profileSearchbar) profileSearchbar.appendChild(memberPicker);
    revealProfileContainer();
  }

  async function loadProfile(member, append) {
    if(disposed)return;
    const id = member.userId;
    const requestId = ++profileRequestSequence;
    const isSameProfile = normalizeId(profileState.userId) === normalizeId(id);
    const existingReviews = append && isSameProfile ? profileState.reviews : [];
    const offset = existingReviews.length;
    const cachedStats = append && isSameProfile ? profileState.stats : null;
    const cachedTotal = append && isSameProfile ? profileState.total : 0;
    const cachedAchievements = append && isSameProfile ? profileState.achievements : null;
    const cachedActivity = append && isSameProfile ? (profileState.activity || []) : [];

    status.textContent = append
      ? `Loading more of ${member.userName}’s reviews…`
      : `Loading ${member.userName}’s profile…`;
    status.classList.remove('bf-error');

    if (!append) {
      profileContainer.replaceChildren();
      const loading = document.createElement('section');
      loading.className = 'bf-card bf-profile-loading';
      loading.setAttribute('role', 'status');
      loading.textContent = `Loading ${member.userName}’s BeeFlix profile…`;
      profileContainer.appendChild(loading);
    } else if (isSameProfile) {
      renderProfile(member, cachedStats, existingReviews, cachedTotal, true, cachedAchievements, cachedActivity);
    }

    try {
      const endpoint = ApiClient.getUrl(`/BeeFlixProfiles/users/${encodeURIComponent(id)}/reviews?limit=50&offset=${offset}`);
      // Reviews are the only required profile request. Optional integrations must
      // never hold the profile hostage, especially on slower mobile connections.
      const reviewsPromise = ApiClient.ajax({ type: 'GET', url: endpoint, dataType: 'json' });
      const achievementsPromise = append && cachedAchievements
        ? Promise.resolve(cachedAchievements)
        : ApiClient.ajax({
            type: 'GET',
            url: ApiClient.getUrl(`/BeeFlixProfiles/users/${encodeURIComponent(id)}/achievements`),
            dataType: 'json'
          }).catch(error => {
            console.warn('[BeeFlix Profiles] Achievement data unavailable:', error);
            return null;
          });

      const showcasePromise=append&&cachedAchievements?.showcase ? Promise.resolve(cachedAchievements.showcase)
        : ApiClient.ajax({type:'GET',url:ApiClient.getUrl('/BeeFlixProfiles/users/'+encodeURIComponent(id)+'/showcase'),dataType:'json'}).catch(()=>null);
      const [data, progress, showcase] = await Promise.all([reviewsPromise, achievementsPromise,showcasePromise]);
      const achievementData = progress || showcase ? {...progress,showcase} : null;
      if (requestId !== profileRequestSequence) return;

      const page = Array.isArray(data.reviews) ? data.reviews : [];
      const stats = data.stats || cachedStats;
      const total = Number.isFinite(Number(data.total)) ? Number(data.total) : cachedTotal;
      const combinedReviews = append ? existingReviews.concat(page) : page;
      profileState = {
        userId: id, total, reviews: combinedReviews, stats,
        achievements: achievementData, activity: cachedActivity
      };

      // Paint the complete profile shell immediately. Feed integrations and
      // backdrop lookups are deliberately deferred until after first render.
      renderProfile(member, stats, combinedReviews, total, false, achievementData, cachedActivity, []);
      status.textContent = `Showing ${combinedReviews.length} of ${total} visible reviews for ${member.userName}.`;

      if (!append) {
        const activityPromise = ApiClient.ajax({
          type: 'GET', url: ApiClient.getUrl('/JellyfinEnhanced/activity?limit=200'), dataType: 'json'
        }).catch(error => {
          console.warn('[BeeFlix Profiles] Profile activity unavailable:', error);
          return { items: [] };
        });
        const achievementActivityPromise = ApiClient.ajax({
          type: 'GET', url: ApiClient.getUrl('/BeeFlixProfiles/activity/achievements?limit=200'), dataType: 'json'
        }).catch(error => {
          console.warn('[BeeFlix Profiles] Profile achievement activity unavailable:', error);
          return { items: [] };
        });

        Promise.all([activityPromise, achievementActivityPromise]).then(async ([activityData, achievementActivityData]) => {
          if (requestId !== profileRequestSequence) return;
          const events = [
            ...(Array.isArray(activityData.items) ? activityData.items : []),
            ...(Array.isArray(achievementActivityData.items) ? achievementActivityData.items : [])
          ].filter(entry => normalizeId(entry.UserId || entry.userId) === normalizeId(id));
          const hidden = await prerollIds(events.map(activityItemId));
          if (requestId !== profileRequestSequence) return;
          const profileActivity = events.filter(entry => !hidden.has(activityItemId(entry)))
            .sort((a, b) => Number(b.Timestamp || b.timestamp || 0) - Number(a.Timestamp || a.timestamp || 0))
            .slice(0, 50);
          profileState = { ...profileState, activity: profileActivity };
          const heroBackdropIds = showcase?.banner||showcase?.favorites?.length ? [] : await resolveHeroBackdropIds(member, profileActivity, combinedReviews);
          if (requestId !== profileRequestSequence) return;
          renderProfile(member, stats, combinedReviews, total, false, achievementData, profileActivity, heroBackdropIds);
          status.textContent = `Showing ${combinedReviews.length} of ${total} visible reviews for ${member.userName}.`;
        }).catch(error => {
          console.warn('[BeeFlix Profiles] Deferred profile enrichment failed:', error);
        });
      } else {
        const heroBackdropIds = showcase?.banner||showcase?.favorites?.length ? [] : await resolveHeroBackdropIds(member, cachedActivity, combinedReviews).catch(error => {
          console.warn('[BeeFlix Profiles] Hero artwork unavailable:', error);
          return [];
        });
        if (requestId === profileRequestSequence && heroBackdropIds.length) {
          renderProfile(member, stats, combinedReviews, total, false, achievementData, cachedActivity, heroBackdropIds);
        }
      }
    } catch (error) {
      if (requestId !== profileRequestSequence) return;
      console.error('[BeeFlix Profiles] Failed to load profile:', error);
      const reason = await describeApiError(error);
      const message = `Could not load ${member.userName}’s profile: ${reason}. Check the plugin version and server logs.`;
      status.textContent = message;
      status.classList.add('bf-error');
      if (append && isSameProfile) {
        renderProfile(member, cachedStats, existingReviews, cachedTotal, false, cachedAchievements, cachedActivity);
      } else {
        const errorCard = document.createElement('section');
        errorCard.className = 'bf-card bf-profile-error bf-error';
        errorCard.setAttribute('role', 'alert');
        errorCard.textContent = message;
        profileContainer.replaceChildren(errorCard);
      }
    }
  }

  async function loadMembers() {
    status.textContent = 'Loading members…';
    status.classList.remove('bf-error');
    memberList.replaceChildren();

    try {
      const endpoint = ApiClient.getUrl('/BeeFlixProfiles/users');
      const data = await ApiClient.ajax({ type: 'GET', url: endpoint, dataType: 'json' });
      if(disposed)return;
      const source = Array.isArray(data.members) ? data.members : [];
      members = source
        .filter(member => member && typeof member.userId === 'string' && typeof member.userName === 'string')
        .map(member => ({ userId: member.userId, userName: member.userName, tag: member.tag || 'Community Member', tagColor: member.tagColor || '#F2C94C', tagId: member.tagId || 'community-member' }))
        .sort((a, b) => a.userName.localeCompare(b.userName, undefined, { sensitivity: 'base' }));

      hubPage?.dispose();hubPage=null;
      renderMemberList('');
      if (!members.length) {
        feedContainer.replaceChildren(el('p','bc-note','No visible members.'));
        selectedName.textContent = 'No members found';
        status.textContent = 'The server returned no eligible members for BeeFlix profiles.';
        return;
      }

      const requestedId = requestedProfileId();
      if (requestedId) {
        const requestedMember = members.find(member => normalizeId(member.userId) === normalizeId(requestedId));
        if (requestedMember) {
          status.textContent = `Opening ${requestedMember.userName}’s profile…`;
          selectMember(requestedMember, { updateUrl: false });
        } else {
          selectedName.textContent = 'Profile unavailable';
          showCommunity();
          selectedAvatar.hidden = true;
          profileContainer.replaceChildren();
          status.textContent = 'That profile is unavailable or you do not have permission to view it.';
          status.classList.add('bf-error');
        }
        return;
      }

      status.textContent = `Loaded ${members.length} members. Browse the community activity or choose a profile.`;
      selectedName.textContent = 'Browse members';
      selectedAvatar.hidden = true;
      setActiveView('community');
      loadCommunityFeed(false);
    } catch (error) {
      if(disposed)return;
      console.error('[BeeFlix Profiles] Failed to load member directory:', error);
      feedContainer.replaceChildren(el('p','bc-note','Could not load members.'), btn('Retry',()=>loadMembers()));
      selectedName.textContent = 'Could not load members';
      const reason = await describeApiError(error);
      status.textContent = `Could not load the member directory: ${reason}. Check the plugin version and server logs.`;
      status.classList.add('bf-error');
      memberList.replaceChildren();
      const empty = document.createElement('div');
      empty.className = 'bf-empty-members';
      empty.textContent = 'Could not load members. Refresh the page to try again.';
      memberList.appendChild(empty);
    }
  }

  pickerToggle.addEventListener('click', () => setPickerOpen(!isMemberListOpen));
  memberSearch.addEventListener('input', () => renderMemberList(memberSearch.value));
  const onDocumentClick = event => {
    if (isMemberListOpen && !event.target.closest('.bf-member-picker')) setPickerOpen(false);
  };
  const onDocumentKeydown = event => {
    if (event.key === 'Escape' && isMemberListOpen) {
      setPickerOpen(false);
      pickerToggle.focus();
    }
  };
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onDocumentKeydown);
  // Jellyfin can reuse an existing Plugin Pages view between Activity visits.
  function onActivityProfileLink() {
    const parts = getHashParts();
    if (!pageRoot.isConnected || parts.params.get('pageUrl') !== '/BeeFlixProfiles/page') return;
    const target = normalizeId(requestedProfileId());
    if(!target){if(selectedMember)showCommunity();return}
    if(normalizeId(selectedMember?.userId)===target)return;
    const member = members.find(m => normalizeId(m.userId) === target);
    if (member) selectMember(member, {updateUrl:false});
  }
  window.addEventListener('hashchange', onActivityProfileLink);
  instanceMap.set(pageRoot, {
    root:pageRoot,sync:syncBeeFlixHeaderState,
    status,
    profileContainer,
    pickerToggle,
    memberList,
    cleanup: () => {
      if(disposed)return;
      disposed=true;
      ++profileRequestSequence;++activityRequestSequence;
      instanceMap.delete(pageRoot);
      window.__bfCurrentProfile=null;
      if(pickerHome && pageRoot.contains(pickerHome) && appTopbar.contains(memberPicker))pickerHome.appendChild(memberPicker);
      pageRoot.classList.remove('bf-view-community','bf-view-profile','bf-view-achievements');
      feedContainer.replaceChildren();profileContainer.replaceChildren();
      document.removeEventListener('click', onDocumentClick);
      document.removeEventListener('keydown', onDocumentKeydown);
      window.removeEventListener('hashchange', onActivityProfileLink);
      clearInterval(hubTimer);hubRequest++;
      hubPage?.dispose();
      window.removeEventListener('hashchange', syncBeeFlixHeaderState);
      document.body.classList.remove('bf-beeflix-page-active', 'bf-beeflix-profile-active');
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta?.dataset.bfOriginalTheme) {
        themeMeta.content = themeMeta.dataset.bfOriginalTheme;
        delete themeMeta.dataset.bfOriginalTheme;
      }
      communityBack.remove();appTopbar.remove();
      appTopbarSpacer.remove();
    }
  });

  window.__bfCurrentProfile=instanceMap.get(pageRoot);
  if(!requestedProfileId()){
    setActiveView('community');
    feedContainer.append(el('div','bc-skeleton'));
  }
  loadMembers();
  }
  window.__bfMount213=mount;
  if(!window.__bfPageLoader213)mount(Array.from(document.querySelectorAll('#BeeFlixProfilesPage')).filter(n=>n.getClientRects().length).at(-1));
})();