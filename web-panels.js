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
    clearStudyView();resetArena();lockNav(false);
    if(resetPage){skillFeedback=null;studyFeedback=null;}
    for(const id of ids) set(id);
    for(const id of ['abilitySearch','activitySearch','studySearch']) $(id).value='';
    if(resetPage) choose('hero',false);
  }
  function choose(page,load=true) {
    if(!['hero','skills','training','study','adventure'].includes(page)) return;
    if((skillBusy||studyBusy||arenaBusy)&&page!==currentPage)return;
    if(currentPage==='skills'&&page!=='skills'&&!skillBusy)clearConfirmation();
    if(currentPage==='adventure'&&page!=='adventure'){arenaSeq++;arenaPlanSeq++;arenaReading=false;arenaPlanning=false;arenaPreview=null;arenaSelected=null;arenaConfirm=null;}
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
    if(page==='adventure') loadArena();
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
  // Cloud Arena 012. All battle outcomes, legal options and rewards are server data.
  const arenaPools=['hp','ap','mp','pp','sp'];
  const arenaKinds=['physical','arcane','heal','guard','focus','recover','wait'];
  const arenaOutcomes={active:'Your turn',victory:'Victory',defeat:'Defeat',surrender:'Surrendered',stalemate:'Round limit reached'};
  const arenaMemory=new Map();
  let arenaCatalog=null,arenaBattle=null,arenaPreview=null,arenaSelected=null,arenaConfirm=null;
  let arenaPosition=null,arenaGroup='Basic attack',arenaSub='Offensive',arenaBusy=false,arenaReading=false,arenaPlanning=false,arenaBlocked=false,arenaSeq=0,arenaPlanSeq=0,arenaNotice='';
  const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const isTile=v=>natural(v)&&v<144;
  const percent=v=>natural(v)&&v<=100;
  const coord=p=>String.fromCharCode(65+p%12)+(Math.floor(p/12)+1);
  const actorIndex=(i,b)=>natural(i)&&i<b.actors.length;
  const validPath=(p,from,to)=>Array.isArray(p)&&p.length>=1&&p.length<=7&&p.every(isTile)&&p[0]===from&&p[p.length-1]===to&&new Set(p).size===p.length&&p.every((x,i)=>i===0||Math.abs(x%12-p[i-1]%12)+Math.abs(Math.floor(x/12)-Math.floor(p[i-1]/12))===1);
  function validArenaBattle(b) {
    if(!(object(b)&&b.version===12&&studyId(b.id)&&isCode(b.template)&&natural(b.revision)&&b.revision<=32&&own(arenaOutcomes,b.status)&&typeof b.practice==='boolean'&&typeof b.eligible==='boolean'&&natural(b.round)&&b.round>=1&&b.round<=30&&
      Array.isArray(b.actors)&&b.actors.length>=2&&b.actors.length<=8&&b.actors.every((a,i)=>object(a)&&isText(a.name)&&a.team===(i===0?0:1)&&isTile(a.pos)&&natural(a.turn)&&object(a.fx)&&arenaPools.every(k=>natural(a[k])&&natural(a['max_'+k])&&a[k]<=a['max_'+k]&&a['max_'+k]>0))&&object(b.actors[0].skills)&&object(b.actors[0].cooldowns)&&Array.isArray(b.walls)&&b.walls.every(isTile)&&Array.isArray(b.order)&&b.order.length===b.actors.length&&new Set(b.order).size===b.order.length&&b.order.every(i=>actorIndex(i,b))&&object(b.paths)&&Object.keys(b.paths).length<=144&&Array.isArray(b.log)&&b.log.length<=16))return false;
    if(b.log.some(l=>!object(l)||!natural(l.round)||!actorIndex(l.actor,b)||!isText(l.name)||!isText(l.action)||!Array.isArray(l.results)||l.results.length>8||l.results.some(r=>!object(r))))return false;
    if(b.status==='active')return b.reward===null&&b.actors[0].hp>0&&own(b.paths,b.actors[0].pos)&&Object.entries(b.paths).every(([p,path])=>String(Number(p))===p&&isTile(Number(p))&&validPath(path,b.actors[0].pos,Number(p))&&path.every(x=>!b.walls.includes(x)));
    const r=b.reward;
    return object(r)&&natural(r.xp)&&natural(r.levels)&&natural(r.elapsed_seconds)&&Array.isArray(r.mastery)&&r.mastery.length<=51&&r.mastery.every(m=>object(m)&&isCode(m.code)&&natural(m.xp)&&natural(m.uses))&&(!b.practice||(r.xp===0&&r.levels===0&&r.elapsed_seconds===0&&r.mastery.length===0));
  }
  function validArena(v) {
    return object(v)&&v.version===12&&typeof v.enabled==='boolean'&&Array.isArray(v.templates)&&v.templates.length<=100&&new Set(v.templates.map(t=>t?.code)).size===v.templates.length&&v.templates.every(t=>object(t)&&isCode(t.code)&&isText(t.name)&&['training','quest'].includes(t.lane)&&natural(t.xp)&&(t.lane==='quest'?t.attribute===null:names.includes(t.attribute))&&typeof t.unlocked==='boolean'&&typeof t.eligible==='boolean')&&(v.battle===null||(validArenaBattle(v.battle)&&v.battle.status==='active'&&v.templates.some(t=>t.code===v.battle.template)));
  }
  function validArenaPreview(p,b,position) {
    return object(p)&&p.revision===b.revision&&p.position===position&&validPath(p.path,b.actors[0].pos,position)&&JSON.stringify(p.path)===JSON.stringify(b.paths[position])&&Array.isArray(p.options)&&p.options.length<=512&&new Set(p.options.map(o=>o?.code+':'+o?.target)).size===p.options.length&&p.options.every(o=>{
      if(!(object(o)&&isCode(o.code)&&own(b.actors[0].skills,o.code)&&isText(o.name)&&arenaKinds.includes(o.kind)&&natural(o.cost)&&(o.resource===null||arenaPools.slice(1).includes(o.resource))&&(o.cost===0||(o.resource&&o.cost<=b.actors[0][o.resource]))&&natural(o.range)&&natural(o.radius)&&isText(o.effect)&&actorIndex(o.target,b)&&b.actors[o.target].hp>0&&Array.isArray(o.targets)&&o.targets.length>=1&&o.targets.length<=3&&o.targets[0]===o.target&&new Set(o.targets).size===o.targets.length&&o.targets.every(i=>actorIndex(i,b)&&b.actors[i].hp>0)))return false;
      const r=o.prediction;
      if(o.kind==='physical'||o.kind==='arcane')return o.targets.every(i=>i>0)&&object(r)&&percent(r.hit)&&percent(r.crit)&&natural(r.normal)&&natural(r.critical);
      if(o.kind==='heal')return o.target===0&&object(r)&&natural(r.heal);
      return o.target===0&&r===null;
    });
  }
  // Persist only opaque battle/request IDs and a command, scoped to account+character.
  // A lost response never causes an automatic write. An explicit retry uses the SAME key.
  function arenaStorageKey(){return 'irontale.arena.v12:'+session.userId+':'+session.hero.id;}
  function validPending(p){
    if(!object(p)||!studyId(p.key))return false;
    if(p.kind==='start')return isCode(p.template)&&typeof p.practice==='boolean';
    return p.kind==='turn'&&studyId(p.battle)&&natural(p.revision)&&p.revision<=32&&isTile(p.position)&&isCode(p.action)&&natural(p.target)&&p.target<8;
  }
  function arenaRecord(){
    const key=arenaStorageKey();
    let r=arenaMemory.get(key);
    if(!r){try{r=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}}
    return {last:studyId(r?.last)?r.last:null,pending:validPending(r?.pending)?r.pending:null};
  }
  function saveArenaRecord(r){
    const key=arenaStorageKey();arenaMemory.set(key,r);
    try{sessionStorage.setItem(key,JSON.stringify(r));}catch{}
  }
  function arenaKey(){
    if(typeof window.crypto?.randomUUID==='function')return window.crypto.randomUUID();
    if(typeof window.crypto?.getRandomValues!=='function')throw Error('Secure random unavailable');
    const a=window.crypto.getRandomValues(new Uint8Array(16));a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;
    const s=Array.from(a,n=>n.toString(16).padStart(2,'0')).join('');
    return s.slice(0,8)+'-'+s.slice(8,12)+'-'+s.slice(12,16)+'-'+s.slice(16,20)+'-'+s.slice(20);
  }
  function resetArena(){
    arenaSeq++;arenaPlanSeq++;arenaCatalog=null;arenaBattle=null;arenaPreview=null;arenaSelected=null;arenaConfirm=null;
    arenaPosition=null;arenaGroup='Basic attack';arenaSub='Offensive';arenaBusy=false;arenaReading=false;arenaPlanning=false;arenaBlocked=false;arenaNotice='';
  }
  const arenaVisible=()=>valid()&&currentPage==='adventure';
  const arenaIdle=()=>arenaVisible()&&!arenaBusy&&!arenaReading&&!skillBusy&&!studyBusy;
  function arenaCanAct(){return arenaIdle()&&!arenaBlocked&&!!arenaCatalog&&!arenaRecord().pending;}
  function arenaTemplate(code){return arenaCatalog?.templates.find(t=>t.code===code);}
  function arenaButton(label,action,disabled=false,primary=false){
    const b=skillButton(label,action,primary);b.disabled=disabled;return b;
  }
  async function arenaRpc(owner,rpc,args,still,timeout=16000){
    let timer,expired=false;
    try{
      const request=async()=>{
        const auth=await owner.db.auth.getSession();
        if(expired||!still()||auth?.error||auth?.data?.session?.user?.id!==owner.userId)throw Error('Session changed');
        const res=await owner.db.rpc(rpc,args);
        if(res?.error)throw Error('Arena request failed');
        return res?.data;
      };
      return await Promise.race([request(),new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error('Timeout'));},timeout);})]);
    }finally{clearTimeout(timer);}
  }
  function acceptArenaBattle(b){
    arenaBattle=b;arenaPosition=b?.actors[0].pos??null;arenaPreview=null;arenaSelected=null;arenaConfirm=null;arenaPlanSeq++;arenaPlanning=false;
  }
  async function loadArena(){
    if(!arenaIdle())return;
    const owner=session,ticket=epoch,seq=++arenaSeq;
    const still=()=>epoch===ticket&&session===owner&&arenaSeq===seq&&arenaVisible();
    arenaReading=true;arenaBlocked=false;arenaNotice='Reading server Arena…';arenaPlanSeq++;arenaPlanning=false;arenaPreview=null;arenaSelected=null;arenaConfirm=null;renderArena();
    try{
      const v=await arenaRpc(owner,'get_irontale_arena',undefined,still);
      if(!still())return;
      if(!validArena(v))throw Error('Invalid catalog');
      arenaCatalog=v;
      let r=arenaRecord(),b=v.battle;
      // get_arena returns ONLY an active battle; a remembered UUID retrieves a terminal receipt.
      if(!b&&r.last){
        b=await arenaRpc(owner,'get_irontale_battle',{p_battle:r.last},still);
        if(!still())return;
        if(!validArenaBattle(b)||b.id!==r.last||!arenaTemplate(b.template))throw Error('Invalid saved battle');
      }
      if(r.pending?.kind==='turn'&&b&&b.id!==r.pending.battle){
        const previous=await arenaRpc(owner,'get_irontale_battle',{p_battle:r.pending.battle},still);
        if(!still())return;
        if(!validArenaBattle(previous)||previous.id!==r.pending.battle||previous.status==='active')throw Error('Unconfirmed previous battle');
        r.pending=null;
      }
      if(r.pending?.kind==='start'&&v.battle){
        // An active owner battle exists, so recover it rather than issuing another start.
        r.pending=null;
        arenaNotice='Resumed the server’s active battle.';
      }else if(r.pending?.kind==='turn'&&b?.id===r.pending.battle&&(b.revision>r.pending.revision||b.status!=='active')){
        r.pending=null;arenaNotice='Recovered the saved server battle.';
      }else arenaNotice='';
      if(b)r.last=b.id;
      saveArenaRecord(r);acceptArenaBattle(b);
      if(r.pending)arenaNotice='Previous request was not confirmed. Check the saved state below. You can explicitly retry the original request with its existing key; nothing is retried automatically.';
    }catch{
      if(still()){arenaCatalog=null;acceptArenaBattle(null);arenaBlocked=true;arenaNotice='Cloud Arena unavailable. Refresh Arena to retry. The database migration or activation may still be pending.';}
    }finally{
      if(still()){arenaReading=false;renderArena();if(arenaBattle?.status==='active'&&arenaCatalog.enabled&&arenaCanAct())planArena(arenaPosition);}
      else if(epoch===ticket&&session===owner&&arenaSeq===seq)arenaReading=false;
    }
  }
  async function planArena(position){
    if(!arenaCanAct()||!arenaCatalog.enabled||arenaBattle?.status!=='active'||!own(arenaBattle.paths,position))return;
    const owner=session,b=arenaBattle,ticket=epoch,seq=++arenaPlanSeq;
    const still=()=>epoch===ticket&&session===owner&&arenaBattle===b&&seq===arenaPlanSeq&&arenaVisible();
    arenaPosition=position;arenaPlanning=true;arenaPreview=null;arenaSelected=null;arenaConfirm=null;arenaNotice='Checking legal actions…';renderArena();
    try{
      const p=await arenaRpc(owner,'preview_irontale_battle',{p_battle:b.id,p_revision:b.revision,p_position:position},still);
      if(!still())return;
      if(!validArenaPreview(p,b,position))throw Error('Invalid preview');
      arenaPreview=p;arenaNotice='';
    }catch{
      if(still()){arenaBlocked=true;arenaNotice='Cannot confirm current legal actions. Refresh Arena before continuing.';}
    }finally{if(still()){arenaPlanning=false;renderArena();}}
  }
  function pickArenaStart(t,practice){
    if(!arenaCanAct()||arenaBattle||!arenaCatalog.enabled||arenaTemplate(t.code)!==t||!t.unlocked||(!practice&&!t.eligible))return;
    arenaConfirm={kind:'start',template:t.code,practice};renderArena();
  }
  function pickArenaOption(o){
    if(!arenaCanAct()||!arenaCatalog.enabled||arenaPlanning||!arenaPreview?.options.includes(o))return;
    arenaSelected=o;arenaConfirm={kind:'turn',battle:arenaBattle.id,revision:arenaBattle.revision,position:arenaPosition,action:o.code,target:o.target};renderArena();
  }
  function pickArenaSurrender(){
    if(!arenaCanAct()||arenaBattle?.status!=='active')return;
    arenaPlanSeq++;arenaPlanning=false;arenaSelected=null;arenaConfirm={kind:'turn',battle:arenaBattle.id,revision:arenaBattle.revision,position:arenaBattle.actors[0].pos,action:'surrender',target:0};renderArena();
  }
  async function confirmArena(c,retry=false){
    if(!arenaIdle()||arenaBlocked||!arenaCatalog||(!retry&&(!arenaCanAct()||arenaConfirm!==c)))return;
    const r=arenaRecord();
    if(retry&&(!r.pending||JSON.stringify(c)!==JSON.stringify(r.pending)))return;
    if(c.kind==='start'){
      const t=arenaTemplate(c.template);
      if(!arenaCatalog.enabled||arenaBattle||!t||!t.unlocked||(!retry&&!c.practice&&!t.eligible))return;
    }else{
      if(arenaBattle?.id!==c.battle||arenaBattle.status!=='active'||arenaBattle.revision!==c.revision||(!arenaCatalog.enabled&&c.action!=='surrender'))return;
      if(!retry&&c.action!=='surrender'&&(!arenaSelected||arenaPlanning||arenaPreview?.revision!==c.revision||arenaPreview.position!==c.position||arenaSelected.code!==c.action||arenaSelected.target!==c.target))return;
    }
    let p;
    try{p=retry?c:{...c,key:arenaKey()};}catch{arenaNotice='Secure request keys unavailable. Use HTTPS or localhost.';renderArena();return;}
    const owner=session,ticket=epoch,still=()=>epoch===ticket&&session===owner&&arenaVisible();
    saveArenaRecord({...r,last:p.kind==='turn'?p.battle:r.last,pending:p});
    arenaBusy=true;arenaPlanSeq++;arenaPlanning=false;arenaPreview=null;arenaSelected=null;arenaConfirm=null;lockNav(true);arenaNotice='Waiting for server confirmation…';renderArena();
    try{
      const args=p.kind==='start'?{p_template:p.template,p_practice:p.practice,p_key:p.key}:{p_battle:p.battle,p_revision:p.revision,p_position:p.position,p_action:p.action,p_target:p.target,p_key:p.key};
      const b=await arenaRpc(owner,p.kind==='start'?'start_irontale_battle':'take_irontale_turn',args,still,20000);
      if(!still())return;
      if(!validArenaBattle(b)||!arenaTemplate(b.template)||(p.kind==='start'?(b.template!==p.template||b.practice!==p.practice||b.revision!==0):(b.id!==p.battle||b.revision!==p.revision+1||b.practice!==arenaBattle.practice)))throw Error('Unconfirmed battle');
      // A replay may return an older receipt. Remember its ID, then read the current revision.
      saveArenaRecord({last:b.id,pending:null});
      acceptArenaBattle(b);
      if(b.status!=='active'&&typeof owner.refresh==='function'){
        await owner.refresh();return;
      }
      arenaBusy=false;lockNav(false);
      await loadArena();
    }catch{
      if(still()){arenaBlocked=true;arenaNotice='Request not confirmed. Refresh Arena to recover server state before any further action. No automatic retry.';}
    }finally{if(still()){arenaBusy=false;lockNav(false);renderArena();}}
  }
  function arenaCategory(o){
    if(o.code==='recover'||o.kind==='heal')return 'Recovery';
    if(o.kind==='guard')return 'Defensive';
    if(o.kind==='focus')return 'Support';
    return 'Offensive';
  }
  function arenaActorCard(a,i){
    const n=node('div',null,'arena-actor entry');
    n.append(node('strong',(i===0?'You':('E'+i))+' · '+a.name+(a.hp===0?' · Defeated':'')));
    for(const k of arenaPools){
      const line=node('div',null,'bar-row'),bar=node('div',null,'bar'),fill=node('i');
      fill.style.width=(100*a[k]/a['max_'+k])+'%';if(k==='hp')fill.style.background=i===0?'var(--green)':'var(--red)';
      bar.append(fill);line.append(node('span',k.toUpperCase()),bar,node('span',a[k]+' / '+a['max_'+k]));n.append(line);
    }
    const effects=Object.entries(a.fx).map(([k,v])=>prettify(k)+(object(v)&&Number.isFinite(v.value)?' ('+v.value+')':''));
    if(effects.length)n.append(msg('Effects: '+effects.join(' · ')));
    if(i===0){
      const cds=Object.entries(a.cooldowns).filter(([k,v])=>natural(v)&&v>a.turn).map(([k,v])=>(a.skills[k]?.name||prettify(k))+': '+(v-a.turn)+' turn(s)');
      if(cds.length)n.append(msg('Cooldowns: '+cds.join(' · ')));
    }
    return n;
  }
  function arenaGrid(b){
    const grid=node('div',null,'arena-grid');grid.setAttribute('aria-label','12 by 12 tactical battlefield');
    const path=new Set(arenaPreview?.path||b.paths[arenaPosition]||[]);
    const targets=new Set((arenaSelected?.targets||[]).map(i=>b.actors[i].pos));
    // AoE outlines highlight only the actual targets from the server preview (not predicted damage).
    for(let p=0;p<144;p++){
      const index=b.actors.findIndex(a=>a.hp>0&&a.pos===p),wall=b.walls.includes(p),can=own(b.paths,p);
      const label=coord(p)+(index>=0?' · '+b.actors[index].name:wall?' · Wall':can?' · Reachable':'');
      const tile=arenaButton(index===0?'Y':index>0?'E'+index:wall?'■':can?'·':'',()=>planArena(p),!can||!arenaCanAct()||!arenaCatalog.enabled||b.status!=='active');
      tile.className=['arena-tile',wall?'wall':'',can?'reachable':'',path.has(p)?'path':'',index===0?'player':index>0?'enemy':'',targets.has(p)?'target':'',arenaPosition===p?'destination':''].filter(Boolean).join(' ');
      tile.setAttribute('aria-label',label);tile.setAttribute('title',label);tile.setAttribute('aria-pressed',String(arenaPosition===p));grid.append(tile);
    }
    return grid;
  }
  function arenaLog(b){
    const rows=b.log.slice().reverse().map(l=>{
      const parts=[];
      for(const r of l.results){
        if(isText(r.name)&&typeof r.hit==='boolean'&&natural(r.hp)&&natural(r.hp_loss)){
          parts.push(r.name+': '+(r.hit?(r.critical?'Critical · ':'')+r.hp_loss+' HP lost'+(natural(r.shield_absorbed)&&r.shield_absorbed?' · shield absorbed '+r.shield_absorbed:''):'Miss')+' · '+r.hp+' HP left'+(natural(r.hit_roll)&&percent(r.hit_chance)?' · roll '+r.hit_roll+' / '+r.hit_chance+'%':''));
        }else if(isText(r.name)&&natural(r.heal)&&natural(r.hp))parts.push(r.name+': +'+r.heal+' HP · '+r.hp+' HP left');
        else if(arenaPools.includes(r.resource)&&natural(r.restored)&&natural(r.current))parts.push(r.resource.toUpperCase()+': +'+r.restored+' · '+r.current+' remaining');
      }
      if(Array.isArray(l.path)&&l.path.every(isTile)&&l.path.length>1)parts.unshift('Move '+l.path.map(coord).join(' → '));
      if(arenaPools.includes(l.resource)&&natural(l.cost)&&l.cost>0)parts.unshift(l.cost+' '+l.resource.toUpperCase()+' spent'+(natural(l.remaining)?' · '+l.remaining+' remaining':''));
      return entry('Round '+l.round+' · '+l.name+' · '+l.action,...parts);
    });
    const n=detail('Recent combat log · '+rows.length,...rows);n.open=true;return n;
  }
  function arenaOption(o,b){
    const p=o.prediction,a=b.actors[0],lines=[o.cost?o.cost+' / '+a[o.resource]+' '+o.resource.toUpperCase():'No energy cost'];
    if(p?.hit!==undefined)lines.push('Hit '+p.hit+'% · Critical '+p.crit+'% on hit',p.normal+' normal / '+p.critical+' critical damage before shields (primary target)');
    if(p?.heal!==undefined)lines.push('Restore '+p.heal+' HP');
    if(o.radius)lines.push('Area radius '+o.radius+' tiles · '+o.targets.map(i=>b.actors[i].name).join(', '));
    if(o.effect)lines.push('Effect: '+prettify(o.effect));
    if(o.code==='recover')lines.push('Restore energy; consumes your turn.');
    const card=entry(o.name+(o.target>0?' → E'+o.target+' '+b.actors[o.target].name:''),...lines);
    card.append(arenaButton(arenaSelected===o?'Selected':'Select '+o.name,()=>pickArenaOption(o),!arenaCanAct()||!arenaCatalog.enabled||arenaPlanning,arenaSelected===o));
    return card;
  }
  function renderArena(){
    const parts=[];
    if(arenaNotice){const notice=node('p',arenaNotice,'status'+(arenaBlocked?' error':''));notice.setAttribute('role','status');parts.push(notice);}
    if(!arenaCatalog){
      if(!arenaReading)parts.push(arenaButton('Refresh Arena',loadArena,!arenaIdle()));
      set('arenaStatus',...parts);return;
    }
    const r=arenaRecord(),b=arenaBattle,can=arenaCanAct(),enabled=arenaCatalog.enabled;
    parts.push(node('p',enabled?'Arena enabled on server':'Arena disabled on server','small'));
    parts.push(arenaButton('Refresh Arena',loadArena,!arenaIdle()));
    if(!enabled)parts.push(msg('Combat starts and turns are unavailable until server activation. Existing battles may be reviewed or surrendered.'));
    if(r.pending){
      const p=r.pending;
      const canRetry=!arenaBlocked&&arenaIdle()&&(p.kind==='start'?enabled&&!b&&arenaTemplate(p.template)?.unlocked:b?.status==='active'&&b.id===p.battle&&b.revision===p.revision&&(enabled||p.action==='surrender'));
      parts.push(entry('Unconfirmed request',p.kind==='start'?'Start '+(arenaTemplate(p.template)?.name||p.template)+(p.practice?' · Practice':' · Official challenge'):'Turn '+p.revision+' · '+prettify(p.action)+' · '+coord(p.position),
        msg('Retrying may carry out the original request if it was not saved. It uses the same request key.'),
        arenaButton('Retry original request',()=>confirmArena(p,true),!canRetry,true)));
    }
    if(!b){
      for(const lane of ['quest','training']){
        parts.push(node('h3',lane==='quest'?'Adventure challenges':'Combat training'));
        for(const t of arenaCatalog.templates.filter(t=>t.lane===lane)){
          const card=entry(t.name,(lane==='quest'?t.xp+' character XP':t.xp+' '+prettify(t.attribute)+' attribute XP')+' · '+(!t.unlocked?'Locked':t.eligible?'Reward eligible':'Practice only'));
          if(t.unlocked){
            const row=node('div',null,'row');
            if(t.eligible)row.append(arenaButton('Start challenge',()=>pickArenaStart(t,false),!enabled||!can,true));
            row.append(arenaButton('Practice · no rewards',()=>pickArenaStart(t,true),!enabled||!can));
            card.append(row);
          }
          if(arenaConfirm?.kind==='start'&&arenaConfirm.template===t.code){
            const c=arenaConfirm;
            card.append(entry('Confirm '+(c.practice?'practice':'official challenge'),c.practice?'No character, attribute or mastery XP; no campaign time.':'An eligible victory may award XP and unlock challenges. Official battles advance campaign time.',
              arenaButton('Confirm start',()=>confirmArena(c),!can,true),arenaButton('Cancel',()=>{arenaConfirm=null;renderArena();},!can)));
          }
          parts.push(card);
        }
      }
      parts.push(msg('Practice uses the same combat rules but does not award XP or unlock challenges. Fitness and recovery rewards are unchanged.'));
    }else{
      const done=b.status!=='active',t=arenaTemplate(b.template);
      parts.push(node('h3',t?.name||prettify(b.template)),node('strong',done?arenaOutcomes[b.status]:'Round '+b.round+' / 30 · Your turn'),msg(b.practice?'Practice · no rewards':'Official challenge'),msg('Initiative: '+b.order.map(i=>b.actors[i].name).join(' → ')));
      if(done){
        const reward=b.reward;parts.push(entry('Server-confirmed result','+'+reward.xp+' '+(t?.lane==='training'?prettify(t.attribute)+' attribute':'character')+' XP','Levels gained: '+reward.levels,'Campaign time added: '+reward.elapsed_seconds+' combat seconds',...reward.mastery.map(m=>(b.actors[0].skills[m.code]?.name||prettify(m.code))+' · +'+m.xp+' mastery XP · '+m.uses+' uses')));
        parts.push(arenaButton('Return to challenges',()=>{if(!arenaCanAct()||arenaBattle!==b)return;saveArenaRecord({last:null,pending:null});acceptArenaBattle(null);loadArena();},!can));
        parts.push(msg('Use Refresh character data to reload your saved stats and rewards.'));
      }
      const layout=node('div',null,'arena-layout'),field=node('div',null,'arena-field stack'),actors=node('div',null,'arena-combatants stack');
      field.append(node('h3','Battlefield'),arenaGrid(b),msg('Y = you · E1/E2 = opponents · ■ = wall. Green tiles are reachable; gold path and border show the destination, red outlines show selected targets.'));
      if(!done)field.append(msg('Destination: '+coord(arenaPosition)+' · '+((b.paths[arenaPosition]?.length||1)-1)+' tile(s). Movement and action commit together.'));
      actors.append(node('h3','Combatants'),...b.actors.map(arenaActorCard));layout.append(field,actors);parts.push(layout);
      if(!done){
        const groups=node('div',null,'row arena-tabs');
        for(const g of ['Basic attack','Active Skills','Items']){
          const button=arenaButton(g,()=>{arenaGroup=g;arenaSelected=null;arenaConfirm=null;renderArena();},!can);
          button.setAttribute('aria-pressed',String(arenaGroup===g));groups.append(button);
        }
        parts.push(node('h3','Choose action'),groups);
        if(arenaGroup==='Active Skills'){
          const sub=node('div',null,'row arena-tabs');
          for(const g of ['Offensive','Defensive','Support','Recovery','Combined Attacks']){
            const button=arenaButton(g,()=>{arenaSub=g;arenaSelected=null;arenaConfirm=null;renderArena();},!can);
            button.setAttribute('aria-pressed',String(arenaSub===g));sub.append(button);
          }
          parts.push(sub);
        }
        if(arenaGroup==='Items'||(arenaGroup==='Active Skills'&&arenaSub==='Combined Attacks'))parts.push(msg('Not available in this solo Arena release.'));
        else if(arenaPlanning)parts.push(msg('Loading legal actions…'));
        else{
          const opts=(arenaPreview?.options||[]).filter(o=>arenaGroup==='Basic attack'?o.code==='basic':o.code!=='basic'&&o.code!=='wait'&&arenaCategory(o)===arenaSub);
          parts.push(...(opts.length?opts.map(o=>arenaOption(o,b)):[msg('No confirmed legal actions in this category. Try another reachable tile or category.')]));
        }
        const wait=arenaPreview?.options.find(o=>o.code==='wait');
        const utilities=node('div',null,'row');
        if(wait)utilities.append(arenaButton('Move / wait',()=>pickArenaOption(wait),!can||!enabled||arenaPlanning));
        utilities.append(arenaButton('Surrender',pickArenaSurrender,!can));
        parts.push(utilities);
        if(arenaConfirm?.kind==='turn'){
          const c=arenaConfirm,surrender=c.action==='surrender';
          parts.push(entry(surrender?'Confirm surrender':'Confirm '+arenaSelected?.name,
            surrender?'End this battle without victory XP. Official combat time already spent may still count.':'Move to '+coord(c.position)+' and use '+arenaSelected?.name+(c.target>0?' on E'+c.target+' '+b.actors[c.target].name:'')+'.',
            arenaButton(surrender?'Confirm surrender':'Confirm turn',()=>confirmArena(c),!can||(!enabled&&!surrender),true),
            arenaButton('Cancel',()=>{arenaConfirm=null;arenaSelected=null;renderArena();},!can)));
        }
      }
      parts.push(arenaLog(b));
    }
    set('arenaStatus',...parts);
  }
  return {init,clear,mount,invalidateStudy};
})();
