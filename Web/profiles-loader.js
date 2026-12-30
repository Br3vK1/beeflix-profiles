// Jellyfin can keep multiple Plugin Pages fragments mounted. Only one may own the header.
(() => {
  'use strict';
  if (window.__bfPageLoader213) return;
  window.__bfPageLoader213 = true;
  let frame=0, loading=false, failed=null;
  function schedule(){
    if(!frame)frame=requestAnimationFrame(scan);
  }
  function visible(root){
    if(!root.getClientRects().length || root.closest('[hidden],[aria-hidden="true"]'))return false;
    const style=getComputedStyle(root);
    return style.visibility!=='hidden' && root.querySelector('#bf-member-list');
  }
  function scan(){
    frame=0;
    const root=Array.from(document.querySelectorAll('#BeeFlixProfilesPage')).filter(visible).at(-1);
    const current=window.__bfCurrentProfile;
    if(current && (current.root!==root || current.status!==root?.querySelector('#bf-status') ||
       current.profileContainer!==root?.querySelector('#bf-profile-result') ||
       current.memberList!==root?.querySelector('#bf-member-list') ||
       current.pickerToggle!==root?.querySelector('#bf-member-picker-toggle'))) current.cleanup();
    if(!root || !window.ApiClient)return;
    if(window.__bfCurrentProfile){window.__bfCurrentProfile.sync();return}
    const status=root.querySelector('#bf-status');
    if(!status || failed===status || loading)return;
    function error(){
      failed=status;status.classList.add('bf-error');
      const retry=document.createElement('button');
      retry.textContent='Retry Community';
      retry.onclick=()=>{failed=null;retry.remove();schedule()};
      status.textContent='Could not open BeeFlix Community. ';
      status.append(retry);
      root.classList.remove('bf-view-community','bf-view-profile','bf-view-achievements');
    }
    if(window.__bfMount213){
      try{window.__bfMount213(root);if(!window.__bfCurrentProfile)error()}
      catch(e){console.error('[BeeFlix] Could not mount profiles',e);error()}
      return;
    }
    loading=true;
    const script=document.createElement('script');
    script.src=window.ApiClient.getUrl('/BeeFlixProfiles/profiles.js?v=2.2.0.0');
    script.onload=()=>{loading=false;script.remove();if(!window.__bfMount213)error();schedule()};
    script.onerror=()=>{loading=false;script.remove();error();schedule()};
    document.head.appendChild(script);
  }
  new MutationObserver(schedule).observe(document.documentElement,{
    childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden','style','aria-hidden']
  });
  for(const event of ['hashchange','pageshow','resize','load'])window.addEventListener(event,schedule);
  document.addEventListener('viewshow',schedule,true);
  schedule();
})();

// Enhance only Jellyfin Enhanced's activity rows. Leave its filters and media links intact.
(() => {
  'use strict';
  if (window.bfActivityIdentity105) return;
  window.bfActivityIdentity105 = true;
  const selector = '.je-activity-row .je-activity-user';
  const normalize = id => String(id || '').replaceAll('-', '').toLowerCase();
  const activeUser = () => normalize(window.ApiClient?.getCurrentUserId?.());
  const names = new WeakMap();
  let cache, scheduled, retry, failures = 0;
  const style = document.createElement('style');
  style.textContent = `
    .je-activity-row .je-activity-line:has(.bf-activity-member) {white-space:normal;overflow-wrap:anywhere}
    .je-activity-user .bf-activity-member {color:inherit;text-decoration:none;cursor:pointer}
    .je-activity-user .bf-activity-member:hover .bf-activity-name,
    .je-activity-user .bf-activity-member:focus-visible .bf-activity-name {text-decoration:underline;text-underline-offset:3px}
    .bf-activity-member .bf-activity-tag {display:inline-block;vertical-align:middle;margin:0 .22em .12em .55em;
      font-size:11px;line-height:1.35;font-weight:700;padding:2px 7px;border-radius:12px;
      color:var(--bf-tag);border:1px solid color-mix(in srgb,var(--bf-tag) 48%,transparent);
      background:color-mix(in srgb,var(--bf-tag) 12%,transparent);max-width:calc(100% - 25px);
      overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  `;
  function index(list) {
    const ids = new Map(), byName = new Map();
    for (const m of list) {
      const id = normalize(m.userId);
      if (!/^[a-f0-9]{32}$/.test(id) || !m.userName) continue;
      ids.set(id, m);
      byName.set(m.userName, byName.has(m.userName) ? null : m);
    }
    return { ids, byName };
  }

  function decorate(node, directory) {
    const link = node.querySelector('.bf-activity-member');
    const label = link ? names.get(node) : node.textContent.trim();
    if (!label) return;
    const row = node.closest('.je-activity-row');
    const avatar = row.querySelector('img.je-activity-avatar')?.getAttribute('src') || '';
    const id = normalize(avatar.match(/\/Users\/([\da-f-]+)\/Images\/Primary/i)?.[1]);
    const options = row.closest('.je-activity-feed')?.querySelectorAll('.je-activity-filter option') || [];
    const matches = Array.from(options).filter(o => o.value && o.textContent === label);
    const member = id ? directory.ids.get(id) : matches.length
      ? (matches.length === 1 && directory.ids.get(normalize(matches[0].value)))
      : directory.byName.get(label);
    if (!member || (!id && member.userName !== label)) {
      if (link) node.textContent = label;
      return;
    }
    const href = '#/userpluginsettings.html?pageUrl=%2FBeeFlixProfiles%2Fpage&profileUserId=' + normalize(member.userId);
    const color = /^#[\da-f]{6}$/i.test(member.tagColor) ? member.tagColor : '#F2C94C';
    if (link && link.getAttribute('href') === href && link.lastChild.textContent === member.tag &&
        link.style.getPropertyValue('--bf-tag') === color) return;
    const anchor = document.createElement('a');
    anchor.className = 'bf-activity-member';
    anchor.href = href;
    anchor.style.setProperty('--bf-tag', color);
    anchor.title = 'View ' + label + ' on BeeFlix';
    const name = document.createElement('span');
    name.className = 'bf-activity-name';
    name.textContent = label;
    const tag = document.createElement('span');
    tag.className = 'bf-activity-tag';
    tag.textContent = member.tag || 'Community Member';
    anchor.append(name, document.createTextNode(' '), tag);
    names.set(node, label);
    node.replaceChildren(anchor);
  }

  async function scan() {
    scheduled = false;
    if (!document.querySelector(selector)) return;
    const client = window.ApiClient;
    const user = activeUser();
    try {
      if (!user || !client?.ajax) throw Error('Waiting for Jellyfin');
      if (!cache || cache.user !== user || Date.now() >= cache.until) {
        cache = {user, until:Date.now()+30000, promise:client.ajax({
          type:'GET', url:client.getUrl('/BeeFlixProfiles/users'), dataType:'json'
        }).then(data => index(data.members))};
      }
      const snapshot = cache;
      const directory = await snapshot.promise;
      if (cache !== snapshot || activeUser() !== user) return;
      failures = 0;
      if (!style.isConnected) document.head.appendChild(style);
      document.querySelectorAll(selector).forEach(node => decorate(node, directory));
    } catch {
      cache = null;
      if (!retry && failures++ < 3) retry = setTimeout(() => { retry=null; schedule(); }, 2000);
    }
  }
  function schedule() {
    if (!scheduled) { scheduled=true; setTimeout(scan, 40); }
  }
  new MutationObserver(records => {
    for (const change of records) {
      for (const node of change.addedNodes) {
        if (node.nodeType === 1 && (node.matches('.je-activity-row,.je-activity-user,.je-activity-avatar-icon') ||
            node.querySelector('.je-activity-user'))) return schedule();
      }
    }
  }).observe(document.documentElement, {childList:true,subtree:true});
  window.addEventListener('hashchange', () => {cache=null; failures=0; schedule();});
  schedule();
})();
