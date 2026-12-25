'use strict';
// Existing 004–012 API; skill changes and quizzes use the archived owner-scoped RPCs.
window.IronTalePanels = (() => {
  const $ = id => document.getElementById(id);
  const ids = ['characterXpDetail','attributeProgress','combatRatings','identityDetails','skillPointSummary','skillStatus','skillConfirmation','abilityLibrary','fitnessProviders','activityLibrary','fitnessHistory','studyStatus','studyNotice','studyActive','studyLessons','studyHistory','arenaStatus'];
  const names = ['strength','agility','endurance','intelligence','vitality'];
  const short = ['STR','AGI','END','INT','VIT'];
  const resources = ['HP','AP','MP','PP','SP'];
  const providerNames = {apple_health:'Apple Health',health_connect:'Android Health Connect',google_health:'Google Health / Fitbit',strava:'Strava',garmin:'Garmin Connect',polar:'Polar Flow'};
  const syncLabels = {disabled:'Disabled',not_connected:'Not connected',idle:'Connection registered',running:'Sync in progress',succeeded:'Last sync succeeded',failed:'Last sync failed',expired:'Last sync expired'};
  const ranks = ['','I','II','III','IV','V'];
  const isText = v => typeof v === 'string';
  const isCode = v => typeof v === 'string' && /^[a-z0-9_]{1,64}$/.test(v);
  const natural = v => Number.isSafeInteger(v) && v >= 0;
  const count = v => natural(v) ? v.toLocaleString('en-US') : '—';
  const prettify = v => String(v).replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
  const trimmed = v => String(v || '').toLowerCase().trim();
  const own = (obj,k) => Object.hasOwn(obj,k);
  function node(tag, value, cls) {
    const n = document.createElement(tag);
    if (value != null) n.textContent = String(value);
    if (cls) n.className = cls;
    return n;
  }
  const msg = value => node('p',value,'small');
  const set = (id,...nodes) => $(id).replaceChildren(...nodes);
  const entry = (title, ...lines) => {
    const n = node('div',null,'entry');
    n.append(node('strong',title),...lines.map(v=>typeof v==='string'?node('p',v):v));
    return n;
  };
  const detail = (title,...lines) => {
    const n=node('details',null,'catalog-item'); n.append(node('summary',title),...lines.map(v=>typeof v==='string'?node('p',v):v)); return n;
  };
  function meter(current, max, label) {
    const wrap=node('div',null,'progress-line');
    wrap.append(node('p',label+' · '+count(current)+(max===null?' (cap; XP retained)':' / '+count(max)+' XP'),'small'));
    if(max!==null) {
      const bar=node('div',null,'bar'), fill=node('i');
      const ratio=max>0?Math.min(100,Math.max(0,current/max*100)):0;
      fill.style.width=ratio+'%'; bar.append(fill); wrap.append(bar);
    }
    return wrap;
  }
  function tile(title,value) {
    const n=node('div',null,'detail-tile'); n.append(node('p',title),node('strong',value));return n;
  }
  function grids(tiles) { const n=node('div',null,'details-grid'); n.append(...tiles);return n; }
  let epoch=0, currentPage='hero', session=null, requested=new Set(), cache={}, requestKeys={};
  let skillSelection=null, skillBusy=false, skillBlocked=false, skillFeedback=null;
  let studyBusy=false,studyBlocked=false,studyQuiz=null,studyPicks=[0,0,0,0,0],studyAbandon=false,studyReview=null,studyFeedback=null;
  function lockNav(locked) {
    $('refreshBtn').disabled=locked;
    document.querySelectorAll('.page-button').forEach(b=>{b.disabled=locked;});
  }
  function skillStatus(message='',kind='') {
    const n=$('skillStatus'); n.textContent=message; n.className='status extra'+(kind?' '+kind:'');
  }
  function clearConfirmation() {
    skillSelection=null; $('skillConfirmation').hidden=true; set('skillConfirmation');
  }
  function skillButton(label,action,primary=false) {
    const b=node('button',label,primary?'primary':''); b.type='button';
    b.addEventListener('click',action); return b;
  }
  function valid() {return session && !document.getElementById('dashboard').hidden;}
  function clear(resetPage=false) {
    epoch++; session=null; requested=new Set(); cache={}; requestKeys={};
    skillBusy=false; skillBlocked=false; clearConfirmation(); skillStatus();
    clearStudyView();lockNav(false);
    if(resetPage){skillFeedback=null;studyFeedback=null;}
    for(const id of ids) set(id);
    for(const id of ['abilitySearch','activitySearch','studySearch']) $(id).value='';
    if(resetPage) choose('hero',false);
  }
  function choose(page,load=true) {
    if(!['hero','skills','training','study','adventure'].includes(page)) return;
    if((skillBusy||studyBusy)&&page!==currentPage)return;
    if(currentPage==='skills'&&page!=='skills'&&!skillBusy)clearConfirmation();
    currentPage=page;
    document.querySelectorAll('.page-button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.page===page)));
    document.querySelectorAll('.workspace-content > .page').forEach(p=>p.hidden=p.id!=='page-'+page);
    if(load&&valid()){
      loadPage(page);
      if(page==='study'&&cache.study){renderLessons();renderStudyActive();}
    }
  }
  function init() {
    document.querySelectorAll('.page-button').forEach(b=>b.addEventListener('click',()=>choose(b.dataset.page)));
    $('abilitySearch').addEventListener('input',()=>{if(!skillBusy)clearConfirmation();renderAbilities();});
    $('activitySearch').addEventListener('input',renderActivities);
    $('studySearch').addEventListener('input',renderLessons);
  }
  function mount(db,hero,userId,refresh) {
    clear(false); session={db,hero,userId,refresh};
    if(skillFeedback && (skillFeedback.userId!==userId||skillFeedback.characterId!==hero.id))skillFeedback=null;
    if(skillFeedback)skillStatus('Skill change confirmed by server. Checking updated character data…');
    if(studyFeedback&&(studyFeedback.userId!==userId||studyFeedback.characterId!==hero.id))studyFeedback=null;
    if(studyFeedback)studyNotice('Checking updated server study data…');
    choose(currentPage);
    if(skillFeedback)loadPage('skills');
    if(studyFeedback)loadPage('study');
  }
  async function request(key,rpc,targets,validator,render) {
    if(!valid()||requested.has(key))return;
    const ticket=epoch, owner=session, keyToken=Symbol(key);
    requestKeys[key]=keyToken;
    const still=()=>ticket===epoch&&session===owner&&requestKeys[key]===keyToken&&valid();
    requested.add(key); targets.forEach(id=>set(id,msg('Loading…')));
    let timer;
    try {
      const result=await Promise.race([
        owner.db.rpc(rpc),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timeout')),12000);})
      ]);
      if(!still())return;
      if(result?.error||!validator(result?.data,owner.hero))throw Error('Optional data unavailable');
      cache[key]=result.data; render(result.data);
    } catch {
      if(still()) {
        delete cache[key]; for(const id of targets) set(id,msg('Unavailable. Refresh character data to retry.'));
        if(key==='rpg') {
          clearConfirmation();
          if(skillFeedback)skillStatus('Server confirmed the skill change, but refreshed RPG data is unavailable. Refresh character data again.','error');
          else skillStatus('Skill changes unavailable until RPG data loads.','error');
        }
        if(key==='study'){
          studyQuiz=null;studyPicks=[0,0,0,0,0];studyAbandon=false;studyBlocked=true;
          studyReview=studyFeedback?.receipt||null;
          studyNotice(studyReview?'Server returned a quiz result, but current study data is unavailable. Refresh again.':'Study Center unavailable. Refresh character data to retry.','error');
          renderStudyActive();
        }
      }
    } finally {clearTimeout(timer);}
  }
  function loadPage(page) {
    if(page==='hero'||page==='skills') request('rpg','get_irontale_rpg',['abilityLibrary','skillPointSummary','combatRatings','identityDetails'],validRpg,renderRpg);
    if(page==='hero') request('attributes','get_irontale_attribute_progress',['attributeProgress'],validAttributeProgress,renderAttribute);
    if(page==='training') {
      request('providers','get_irontale_fitness_providers',['fitnessProviders'],validProviders,renderProviders);
      request('activities','get_irontale_fitness_activities',['activityLibrary'],validActivities,renderActivities);
      request('history','get_irontale_fitness_history',['fitnessHistory'],validHistory,renderHistory);
      request('sync','get_irontale_fitness_sync_status',[],validSync,()=>{if(cache.providers)renderProviders(cache.providers);});
    }
    if(page==='study') request('study','get_irontale_study',['studyStatus','studyLessons','studyHistory'],validStudy,renderStudy);
    if(page==='adventure') request('arena','get_irontale_arena',['arenaStatus'],validArena,renderArena);
  }
  function validAttributeProgress(v) {
    return v&&v.threshold===100&&Array.isArray(v.attributes)&&v.attributes.length===5&&
      v.attributes.every((a,i)=>a&&a.attribute===names[i]&&[a.value,a.total_xp,a.current_xp].every(natural)&&a.current_xp===a.total_xp%100&&a.required_xp===100)&&
      Array.isArray(v.history)&&v.history.length<=20&&v.history.every(a=>a&&names.includes(a.attribute)&&natural(a.old_value)&&a.new_value===a.old_value+1&&natural(a.total_xp)&&Number.isFinite(Date.parse(a.created_at)));
  }
  function renderAttribute(v) {
    const history=detail('Attribute level-up history',...(v.history.length?v.history.map(a=>entry(prettify(a.attribute)+' · '+a.old_value+' → '+a.new_value,count(a.total_xp)+' total XP')):[msg('No recorded attribute level-ups.')]));
    set('attributeProgress',...v.attributes.map(a=>meter(a.current_xp,a.required_xp,prettify(a.attribute))),history);
  }
  function validRpg(v,hero) {
    const ratingKeys=['physical_power','arcane_power','accuracy','evasion','initiative','physical_defense','magical_defense'];
    return v&&v.version===11&&v.character_id===hero.id&&v.level===hero.level&&v.class===hero.class&&
      [v.total_xp,v.level_xp,v.skill_points].every(natural)&&(v.next_xp===null||(natural(v.next_xp)&&v.next_xp>0))&&
      isText(v.race)&&typeof v.race_locked==='boolean'&&(v.path===null||isText(v.path))&&v.profile&&
      ['pronouns','appearance','background'].every(k=>isText(v.profile[k]))&&(v.profile.title===null||isText(v.profile.title))&&
      Array.isArray(v.paths)&&v.paths.every(p=>p&&isText(p.name)&&isText(p.description))&&
      Array.isArray(v.races)&&v.races.every(r=>r&&isText(r.name)&&Array.isArray(r.bonus)&&r.bonus.length===5&&r.bonus.every(natural))&&
      v.ratings&&ratingKeys.every(k=>natural(v.ratings[k]))&&Array.isArray(v.abilities)&&v.abilities.length<=500&&
      new Set(v.abilities.filter(a=>a&&a.code!==null).map(a=>a.code)).size===v.abilities.filter(a=>a&&a.code!==null).length&&
      v.abilities.every(a=>a&&(a.code===null||isCode(a.code))&&[a.name,a.description,a.category].every(isText)&&natural(a.rank)&&a.rank<=5&&natural(a.cost)&&natural(a.times_used)&&natural(a.min_level)&&typeof a.eligible==='boolean'&&(a.resource===null||isText(a.resource))&&(a.path===null||isText(a.path))&&a.mastery&&[a.mastery.level,a.mastery.current_xp,a.mastery.total_xp,a.mastery.bonus_percent].every(natural)&&(a.mastery.required_xp===null||(natural(a.mastery.required_xp)&&a.mastery.required_xp>0)));
  }
  function renderRpg(v) {
    set('characterXpDetail',meter(v.level_xp,v.next_xp,'Level progress'));
    renderSkillPoints(v);
    if(skillFeedback) {
      const f=skillFeedback, saved=v.abilities.find(a=>a.code===f.code);
      if(saved&&saved.rank>=f.rank){
        skillStatus(f.name+' reached Rank '+ranks[f.rank]+'. Server data refreshed.','success');
        skillFeedback=null;
      } else {
        skillBlocked=true;
        skillStatus('Skill change was returned by the server, but the refreshed rank does not match. Refresh before spending again.','error');
      }
    }
    set('combatRatings',node('h3','Base combat ratings'),grids(Object.entries(v.ratings).filter(([k,x])=>natural(x)).map(([k,x])=>tile(prettify(k),count(x)))));
    const identity=[entry(v.race+' · '+v.class,v.race_locked?'Race choice locked':'Race choice not locked',v.path?'Path: '+v.path:'No class path selected')];
    if(v.profile.title)identity.push(entry('Title',v.profile.title));
    for(const k of ['pronouns','appearance','background'])if(v.profile[k])identity.push(entry(prettify(k),v.profile[k]));
    identity.push(detail('Race library',...v.races.map(r=>entry(r.name,r.bonus.map((n,i)=>n?'+'+n+' '+resources[i]:null).filter(Boolean).join(' · ')||'No resource bonus'))),
      detail('Class paths',...v.paths.map(p=>entry(p.name,p.description)),msg('Path selection is not enabled in this web release.')));
    set('identityDetails',...identity);
    renderAbilities();
  }
  function renderSkillPoints(v) {
    set('skillPointSummary',grids([tile('Skill points available',count(v.skill_points)),tile('Learned abilities',count(v.abilities.filter(a=>a.rank>0).length))]),
      msg('One skill point per newly earned character level. Learn or upgrade an eligible ability for 1 point. Maximum ability rank V. Mastery XP is separate and cannot be purchased.'));
  }
  function skillReason(a) {
    if(!a.code)return 'Legacy ability: no upgrade option in this catalog.';
    if(a.rank>=5)return 'Maximum ability rank.';
    if(!a.eligible)return 'Locked: meet the level and class/path requirements.';
    if(!cache.rpg||cache.rpg.skill_points<1)return 'No skill points available.';
    if(skillBlocked)return 'Refresh character data before another change.';
    if(skillBusy||studyBusy)return 'Saving character change…';
    if(typeof session?.refresh!=='function')return 'Skill changes unavailable.';
    return '';
  }
  function skillCard(a) {
    const learned=a.rank>0, reason=skillReason(a);
    const card=detail(a.name+(learned?' · Rank '+ranks[a.rank]:' · Not learned'),
      a.description,a.category+' · '+(a.resource?count(a.cost)+' '+a.resource.toUpperCase():'No listed resource cost'),
      (a.path?a.path+' · ':'')+'Level '+a.min_level+' requirement');
    if(learned){
      card.append(meter(a.mastery.current_xp,a.mastery.required_xp,'Mastery Lv. '+a.mastery.level),
        msg(count(a.times_used)+' uses · '+count(a.mastery.total_xp)+' total mastery XP · +'+count(a.mastery.bonus_percent)+'% mastery power in Arena'));
    }
    if(reason)card.append(msg(reason));
    else card.append(skillButton(learned?'Upgrade to Rank '+ranks[a.rank+1]+' · 1 point':'Learn Rank I · 1 point',()=>selectSkill(a),true));
    return card;
  }
  function renderAbilities() {
    if(!cache.rpg)return;
    const query=trimmed($('abilitySearch').value);
    const learned=cache.rpg.abilities.filter(a=>a.rank>0);
    const rows=cache.rpg.abilities.filter(a=>a.rank===0&&trimmed([a.name,a.description,a.category,a.path||''].join(' ')).includes(query));
    set('spellList',...(learned.length?learned.map(skillCard):[msg('No learned abilities returned by the server.')]));
    set('abilityLibrary',msg(rows.length+' unlearned abilities matching your search'),...(rows.length?rows.map(skillCard):[msg('No matching abilities.')]));
  }
  function selectSkill(a) {
    if(!valid()||currentPage!=='skills'||skillBusy||studyBusy||skillBlocked)return;
    const current=cache.rpg?.abilities.find(x=>x.code===a.code);
    if(!current||current.rank!==a.rank||skillReason(current))return;
    const selected={code:current.code,rank:current.rank,name:current.name};
    skillSelection=selected;
    const confirm=skillButton('Confirm · spend 1 skill point',()=>spendSelectedSkill(selected),true);
    const cancel=skillButton('Cancel',()=>{if(!skillBusy&&skillSelection===selected)clearConfirmation();});
    const row=node('div',null,'row');row.append(confirm,cancel);
    set('skillConfirmation',node('strong',current.name+' · '+(current.rank?'Rank '+ranks[current.rank]+' → ':'Learn ')+'Rank '+ranks[current.rank+1]),
      msg('Cost: 1 of '+count(cache.rpg.skill_points)+' available skill points. This change will be saved to your character.'),row);
    $('skillConfirmation').hidden=false;
    confirm.focus();
  }
  async function spendSelectedSkill(selected) {
    const owner=session, ticket=epoch;
    if(!selected||skillSelection!==selected||!valid()||currentPage!=='skills'||skillBusy||studyBusy||skillBlocked)return;
    const still=()=>epoch===ticket&&session===owner&&valid();
    const a=cache.rpg?.abilities.find(x=>x.code===selected.code);
    if(!a||a.rank!==selected.rank||skillReason(a))return;
    skillBusy=true;
    lockNav(true);
    clearConfirmation(); renderAbilities();
    skillStatus('Saving '+selected.name+'…');
    let timer, expired=false;
    try {
      // Check the current auth session immediately before making the owner-scoped request.
      const action=async()=>{
        const auth=await owner.db.auth.getSession();
        if(expired||!still()||auth?.error||auth?.data?.session?.user?.id!==owner.userId)throw Error('Session changed');
        return owner.db.rpc('spend_irontale_skill_point',{p_code:selected.code,p_expected_rank:selected.rank});
      };
      const result=await Promise.race([action(),new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error('Timeout'));},20000);})]);
      if(!still())return;
      if(result?.error||result?.data!==selected.rank+1)throw Error('Unconfirmed skill change');
      skillFeedback={userId:owner.userId,characterId:owner.hero.id,code:selected.code,name:selected.name,rank:result.data};
      // Do not change local points/rank/resources optimistically. Rehydrate from server.
      await owner.refresh();
    } catch {
      if(still()){
        skillBlocked=true;
        skillStatus('Skill change could not be confirmed. Refresh character data and check your rank and points before trying again. No automatic retry was made.','error');
      }
    } finally {
      clearTimeout(timer);
      if(still()){
        skillBusy=false; lockNav(false);
        renderAbilities();
      }
    }
  }
  function validProviders(v) {
    return Array.isArray(v)&&v.length<=30&&v.every(p=>p&&isText(p.name)&&isText(p.provider)&&['native','oauth'].includes(p.transport)&&typeof p.verifier_enabled==='boolean'&&typeof p.rewards_enabled==='boolean'&&(!p.rewards_enabled||p.verifier_enabled));
  }
  function validSync(v) {return v&&typeof v.enabled==='boolean'&&Array.isArray(v.providers)&&v.providers.every(p=>p&&own(providerNames,p.provider)&&own(syncLabels,p.status)&&typeof p.connected==='boolean'&&typeof p.enabled==='boolean');}
  function renderProviders(v) {
    const sync=cache.sync;
    set('fitnessProviders',msg(sync?(sync.enabled?'Server sync flag on':'Server sync disabled'):'Sync status unavailable'),
      ...(v.length?v.map(p=>{const s=sync?.providers.find(x=>x.provider===p.provider);return entry(p.name,p.transport==='native'?'Native app required':'OAuth setup required',p.rewards_enabled?'Server reward flag on':'Rewards off',s?syncLabels[s.status]:'Connection status unavailable');}):[msg('No providers registered.')]));
  }
  const profileFields=['strength','agility','endurance','vitality'];
  function validActivities(v) {return Array.isArray(v)&&v.length<=2000&&v.every(a=>a&&[a.name,a.category,a.activity_code].every(isText)&&profileFields.every(k=>natural(a[k+'_pct'])&&a[k+'_pct']<=100)&&profileFields.reduce((sum,k)=>sum+a[k+'_pct'],0)===100);}
  function renderActivities() {
    if(!cache.activities)return;
    const query=trimmed($('activitySearch').value);
    const rows=cache.activities.filter(a=>trimmed(a.name+' '+a.category+' '+a.activity_code).includes(query)).slice().sort((a,b)=>a.name.localeCompare(b.name));
    set('activityLibrary',msg(rows.length+' matching activities'),...(rows.length?rows.map(a=>detail(a.name,prettify(a.category),...profileFields.map(k=>prettify(k)+' · '+a[k+'_pct']+'% of the game attribute distribution'))):[msg('No matching activities.')]));
  }
  function validHistory(v) {return Array.isArray(v)&&v.length<=20&&v.every(a=>a&&isText(a.name)&&natural(a.xp_awarded)&&a.xp_awarded<=20&&a.xp_awarded>0&&Number.isFinite(Date.parse(a.awarded_at))&&profileFields.every(k=>natural(a[k+'_xp']))&&profileFields.reduce((sum,k)=>sum+a[k+'_xp'],0)===a.xp_awarded);}
  function renderHistory(v) {
    set('fitnessHistory',...(v.length?v.map(a=>entry(a.name+' · +'+count(a.xp_awarded)+' XP',isText(a.provider_name)?a.provider_name:'Provider not supplied',new Date(a.awarded_at).toLocaleDateString(),profileFields.map(k=>prettify(k)+' +'+a[k+'_xp']).join(' · '))):[msg('No verified fitness rewards recorded.')]));
  }
  const studyDecisions={
    awarded:'Intelligence XP awarded.',
    failed:'Not passed. Review the lesson when ready.',
    already_rewarded:'This lesson has already awarded XP. Practice remains available.',
    limited:'The server reward limit has been reached.',
    recovery:'Recovery mode is active. Study rewards are paused.',
    disabled:'Study rewards are disabled on the server.'
  };
  const studyId=x=>isText(x)&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
  const studyCode=x=>isText(x)&&/^[a-z0-9_]{1,48}$/.test(x);
  const studyText=x=>isText(x)&&x.length>0&&x.length<=4000;
  function validStudyQuiz(q) {
    return q&&studyId(q.id)&&studyCode(q.lesson_code)&&Array.isArray(q.questions)&&q.questions.length===5&&
      q.questions.every(x=>x&&Object.keys(x).sort().join(',')==='choices,prompt'&&studyText(x.prompt)&&Array.isArray(x.choices)&&x.choices.length===4&&
        x.choices.every(studyText)&&new Set(x.choices).size===4);
  }
  function validStudyOutcome(r) {
    return r&&studyId(r.id)&&studyCode(r.lesson_code)&&natural(r.score)&&r.score<=5&&[0,20].includes(r.xp_awarded)&&own(studyDecisions,r.decision)&&
      (r.xp_awarded===20)===(r.decision==='awarded')&&(r.score<4)===(r.decision==='failed');
  }
  function validStudyReceipt(r,q) {
    if(!validStudyOutcome(r)||r.status!=='submitted'||r.id!==q.id||r.lesson_code!==q.lesson_code||
      typeof r.replayed!=='boolean'||!Array.isArray(r.review)||r.review.length!==5)return false;
    if(r.xp_awarded===20&&(!natural(r.old_int)||!natural(r.new_int)||!natural(r.total_int_xp)||r.total_int_xp<20||
      r.new_int!==r.old_int+(Math.floor(r.total_int_xp/100)-Math.floor((r.total_int_xp-20)/100))))return false;
    if(r.xp_awarded===0&&[r.old_int,r.new_int,r.total_int_xp].some(x=>x!==null))return false;
    return r.review.every((x,i)=>x&&x.prompt===q.questions[i].prompt&&q.questions[i].choices.includes(x.answer)&&studyText(x.explanation)&&typeof x.correct==='boolean')&&
      r.review.filter(x=>x.correct).length===r.score;
  }
  function validStudy(v) {
    return v&&typeof v.rewards_enabled==='boolean'&&typeof v.recovery_mode==='boolean'&&
      natural(v.daily_awards)&&v.daily_awards<=1&&natural(v.weekly_awards)&&v.weekly_awards<=4&&v.weekly_awards>=v.daily_awards&&
      natural(v.intelligence)&&natural(v.total_xp)&&v.current_xp===v.total_xp%100&&
      Array.isArray(v.lessons)&&v.lessons.length>0&&v.lessons.length<=200&&
      v.lessons.every(l=>l&&studyCode(l.code)&&['subject','title','difficulty','notes'].every(k=>studyText(l[k]))&&typeof l.rewarded==='boolean')&&
      new Set(v.lessons.map(l=>l.code)).size===v.lessons.length&&
      (v.active===null||(validStudyQuiz(v.active)&&v.lessons.some(l=>l.code===v.active.lesson_code)))&&
      Array.isArray(v.history)&&v.history.length<=20&&v.history.every(r=>validStudyOutcome(r)&&v.lessons.some(l=>l.code===r.lesson_code)&&isText(r.finished_at)&&Number.isFinite(Date.parse(r.finished_at)))&&
      new Set(v.history.map(r=>r.id)).size===v.history.length;
  }
  function studyNotice(message='',kind='') {
    const n=$('studyNotice');n.textContent=message;n.className='status extra'+(kind?' '+kind:'');
  }
  function clearStudyView() {
    studyBusy=false;studyBlocked=false;studyPicks=[0,0,0,0,0];studyQuiz=null;studyReview=null;studyAbandon=false;
    $('studyActive').hidden=true;set('studyActive');studyNotice();
  }
  function studyCanAct() {
    return valid()&&currentPage==='study'&&!studyBusy&&!skillBusy&&!studyBlocked&&!!cache.study&&typeof session?.refresh==='function';
  }
  function studyPolicy(v) {
    if(v.recovery_mode)return 'Recovery mode active: study rewards paused. Practice remains available.';
    if(!v.rewards_enabled)return 'Study rewards disabled on server. Practice remains available.';
    if(v.daily_awards>=1||v.weekly_awards>=4)return 'Server reward limit reached. Practice remains available.';
    return 'An eligible pass may award 20 Intelligence attribute XP.';
  }
  function studyLessonName(code) {return cache.study?.lessons.find(l=>l.code===code)?.title||prettify(code);}
  function studyHistory(v) {
    set('studyHistory',...(v.history.length?v.history.map(r=>entry(studyLessonName(r.lesson_code)+' · '+r.score+'/5',
      '+'+r.xp_awarded+' INT XP · '+new Date(r.finished_at).toLocaleDateString(),studyDecisions[r.decision])):[msg('No submitted quizzes yet.')]));
  }
  function renderStudy(v) {
    if(studyQuiz?.id!==v.active?.id||JSON.stringify(studyQuiz?.questions)!==JSON.stringify(v.active?.questions)){
      studyPicks=[0,0,0,0,0];studyAbandon=false;
    }
    studyQuiz=v.active;
    set('studyStatus',grids([tile('Intelligence',count(v.intelligence)),tile('Total Intelligence XP',count(v.total_xp))]),
      meter(v.current_xp,100,'Intelligence attribute progress'),msg(studyPolicy(v)),
      msg('Pass with 4 of 5 correct. 100 cumulative INT XP grants +1 Intelligence. One reward per lesson; server caps are 1 per rolling 24 hours and 4 per rolling 7 days. These are limits, not targets.'),
      msg('Study is optional. No streaks or missed-day penalties. Quizzes check answers, not actual study time or independent learning.'));
    if(studyFeedback) {
      const f=studyFeedback;
      if(f.receipt){
        studyReview=f.receipt;
        const stored=v.history.find(r=>r.id===f.receipt.id);
        if(stored&&stored.score===f.receipt.score&&stored.xp_awarded===f.receipt.xp_awarded&&stored.decision===f.receipt.decision&&stored.lesson_code===f.receipt.lesson_code){
          studyNotice('Saved quiz result loaded from the server.','success');studyFeedback=null;
        }else{
          studyBlocked=true;
          studyNotice('The server returned a result, but the refreshed history does not match. Refresh character data again.','error');
        }
      }else{
        if(f.activeId&&v.active?.id!==f.activeId)studyNotice('The server opened a quiz, but it is no longer active. Check the lesson library.','error');
        else studyNotice(f.message,f.kind||'');
        studyFeedback=null;
      }
    }
    studyHistory(v);renderLessons();renderStudyActive();
  }
  function renderLessons() {
    if(!cache.study)return;
    const query=trimmed($('studySearch').value);
    const rows=cache.study.lessons.filter(l=>trimmed(l.title+' '+l.subject+' '+l.difficulty).includes(query));
    set('studyLessons',msg(rows.length+' matching lessons'),...(rows.length?rows.map(l=>{
      const card=detail(l.title,l.subject+' · '+l.difficulty,l.notes,l.rewarded?'Previously rewarded · practice only':'No reward recorded');
      if(studyQuiz)card.append(msg('Finish or abandon the open quiz before starting another.'));
      else if(studyReview)card.append(msg('Close the quiz review before starting another.'));
      else if(studyCanAct())card.append(skillButton(l.rewarded?'Practice quiz':'Start quiz',()=>startStudy(l.code),true));
      return card;
    }):[msg('No matching lessons.')]));
  }
  function renderStudyActive() {
    const host=$('studyActive');host.hidden=!studyQuiz&&!studyReview;
    if(host.hidden){set('studyActive');return;}
    if(studyReview){
      const r=studyReview;
      const close=skillButton('Back to lessons',()=>{
        if(studyBusy)return;studyReview=null;renderLessons();renderStudyActive();
      });
      set('studyActive',node('h2','Quiz results · '+studyLessonName(r.lesson_code)),
        grids([tile('Score',r.score+' / 5'),tile('Intelligence XP',r.xp_awarded?'+'+r.xp_awarded+' XP':'0 XP')]),
        msg(studyDecisions[r.decision]),...(r.replayed?[msg('Saved result (replayed). No additional XP was granted.')]:[]),
        ...(r.xp_awarded>0?[msg('Intelligence '+r.old_int+' → '+r.new_int+' · '+r.total_int_xp+' total INT XP')]:[]),
        ...r.review.map((x,i)=>entry((i+1)+'. '+(x.correct?'Correct':'Review')+' · '+x.prompt,'Correct answer: '+x.answer,x.explanation)),
        close);
      return;
    }
    const q=studyQuiz, can=studyCanAct();
    const answered=studyPicks.filter(n=>n>=1&&n<=4).length;
    const parts=[node('h2','Quiz · '+studyLessonName(q.lesson_code)),msg('Choose one answer per question. You may navigate away and return; draft answers are not saved after a refresh or sign-out.')];
    const options=[];
    for(const [i,item] of q.questions.entries()){
      const group=node('div',null,'entry stack'), heading=node('strong',(i+1)+'. '+item.prompt);
      group.append(heading);options[i]=[];
      for(const [j,choice] of item.choices.entries()){
        const b=skillButton(String.fromCharCode(65+j)+'. '+choice,()=>{
          if(!studyCanAct()||studyQuiz!==q)return;
          studyPicks[i]=j+1;updateSelections();
        },studyPicks[i]===j+1);
        b.setAttribute('aria-pressed',String(studyPicks[i]===j+1));b.disabled=!can;
        options[i].push(b);group.append(b);
      }
      parts.push(group);
    }
    const answeredCount=msg(answered+' / 5 answered');
    const submit=skillButton('Submit answers',()=>submitStudy(q),true);
    submit.disabled=!can||answered!==5;
    function updateSelections() {
      for(const [i,list] of options.entries())for(const [j,b] of list.entries()){
        b.className=studyPicks[i]===j+1?'primary':'';
        b.setAttribute('aria-pressed',String(studyPicks[i]===j+1));
      }
      const n=studyPicks.filter(x=>x>=1&&x<=4).length;
      answeredCount.textContent=n+' / 5 answered';submit.disabled=!studyCanAct()||n!==5;
    }
    const abandon=skillButton('Abandon quiz',()=>{if(studyCanAct()&&studyQuiz===q){studyAbandon=true;renderStudyActive();}});
    abandon.disabled=!can;
    parts.push(answeredCount,submit);
    if(studyAbandon){
      const confirm=skillButton('Confirm abandonment',()=>cancelStudy(q));
      const keep=skillButton('Keep quiz',()=>{studyAbandon=false;renderStudyActive();});
      confirm.disabled=!can;keep.disabled=!can;
      parts.push(msg('Abandon this attempt without submitting or awarding XP?'),confirm,keep);
    }else parts.push(abandon);
    set('studyActive',...parts);
  }
  async function runStudyAction(rpc,args,validateResult,pendingText) {
    if(!studyCanAct())return;
    const owner=session,ticket=epoch,still=()=>epoch===ticket&&session===owner&&valid();
    studyBusy=true;lockNav(true);studyNotice(pendingText);renderLessons();renderStudyActive();
    let timer,expired=false;
    try {
      const action=async()=>{
        const auth=await owner.db.auth.getSession();
        if(expired||!still()||auth?.error||auth?.data?.session?.user?.id!==owner.userId)throw Error('Session changed');
        return owner.db.rpc(rpc,args);
      };
      const res=await Promise.race([action(),new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error('Timeout'));},20000);})]);
      if(!still())return;
      if(res?.error)throw Error('Study request error');
      const feedback=validateResult(res?.data);
      if(!feedback)throw Error('Unconfirmed study response');
      studyFeedback={userId:owner.userId,characterId:owner.hero.id,...feedback};
      // Refresh all server-owned attributes, resources, receipts, and study state.
      await owner.refresh();
    }catch{
      if(still()){
        studyBlocked=true;studyNotice('Study request could not be confirmed. Refresh character data to check the open quiz or saved history before trying again. No automatic retry was made.','error');
      }
    }finally{
      clearTimeout(timer);
      if(still()){studyBusy=false;lockNav(false);renderLessons();renderStudyActive();}
    }
  }
  function startStudy(code) {
    if(!studyCanAct()||studyQuiz||studyReview||!cache.study.lessons.some(l=>l.code===code))return;
    const known=new Set(cache.study.lessons.map(l=>l.code));
    return runStudyAction('start_irontale_quiz',{p_lesson:code},r=>{
      if(r?.status==='limited')return {message:'The server quiz-session limit has been reached. You can still read lessons.',kind:'error'};
      if(r?.status==='ready'&&validStudyQuiz(r.quiz)&&known.has(r.quiz.lesson_code))return {activeId:r.quiz.id,message:'Quiz opened. Answer the five questions when ready.'};
      return null;
    },'Opening quiz…');
  }
  function submitStudy(q) {
    if(!studyCanAct()||studyQuiz!==q||!studyPicks.every(x=>Number.isInteger(x)&&x>=1&&x<=4))return;
    const answers=studyPicks.slice();
    return runStudyAction('submit_irontale_quiz',{p_attempt:q.id,p_answers:answers},r=>{
      if(r?.status==='closed')return {message:'This quiz is closed or expired. Check your saved history.',kind:'error'};
      return validStudyReceipt(r,q)?{receipt:r}:null;
    },'Submitting answers for server grading…');
  }
  function cancelStudy(q) {
    if(!studyCanAct()||studyQuiz!==q||!studyAbandon)return;
    return runStudyAction('cancel_irontale_quiz',{p_attempt:q.id},r=>{
      if(r?.status==='abandoned')return {message:'Quiz abandoned without submitting.',kind:'success'};
      if(r?.status==='closed')return {message:'This quiz was already closed. Check your history.'};
      return null;
    },'Closing quiz…');
  }
  function invalidateStudy() {
    // The active server request rehydrates all panels; don't race it with an optional read.
    if(studyBusy)return;
    if(requested.has('study')){
      delete cache.study;delete requestKeys.study;requested.delete('study');
      studyQuiz=null;studyPicks=[0,0,0,0,0];studyAbandon=false;
      set('studyStatus',msg('Recovery updated. Open Study Center to reload.'));set('studyLessons');set('studyHistory');
      renderStudyActive();
      if(currentPage==='study'&&valid())loadPage('study');
    }
  }
  function validArena(v) {return v&&v.version===12&&typeof v.enabled==='boolean'&&Array.isArray(v.templates)&&v.templates.length<=100&&v.templates.every(t=>t&&isText(t.name)&&['training','quest'].includes(t.lane)&&typeof t.unlocked==='boolean'&&typeof t.eligible==='boolean');}
  function renderArena(v) {
    set('arenaStatus',entry(v.enabled?'Server Arena enabled':'Arena disabled on server',v.battle?'An existing battle was returned by the server. This release cannot submit combat actions.':'No active battle returned.'),
      ...v.templates.map(t=>entry(t.name,(t.lane==='training'?'Training':'Quest')+' · '+(!t.unlocked?'Locked':t.eligible?'Reward eligibility reported':'Practice only'))));
  }
  return {init,clear,mount,invalidateStudy};
})();
