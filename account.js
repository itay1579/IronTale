'use strict';
const PROJECT_URL = 'https://vwruwcxjjjfeaaiydxuy.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_zjuEY5QrOq_xZAw_-vwzjA_y8J9H1Yi';
const ACCOUNT_URL = 'https://itay1579.github.io/IronTale/account.html';
const byId = id => document.getElementById(id);
const classDefs = {
  Warrior: {stats:[8,5,7,3,7], desc:'Melee offense'},
  Assassin: {stats:[5,10,5,5,5], desc:'Speed & precision'},
  Mage: {stats:[3,4,5,12,6], desc:'Arcane power'},
  Ranger: {stats:[5,8,8,4,5], desc:'Range & mobility'},
  Guardian: {stats:[6,3,8,3,10], desc:'Defense & survival'},
  Adventurer: {stats:[6,6,6,6,6], desc:'Balanced growth'}
};
const attributes = ['strength','agility','endurance','intelligence','vitality'];
const abbreviations = ['STR','AGI','END','INT','VIT'];
const screens = ['loading','guest','recovery','creation','dashboard','failed'];
let db, activeUser = null, generation = 0, recoveryMode = false, authMode = 'login', booted = false, hydratedUser = null;

const initialFragment = new URLSearchParams(location.hash.slice(1));
const initialQuery = new URLSearchParams(location.search);
const recoveryLink = initialFragment.get('type') === 'recovery' || initialQuery.get('type') === 'recovery';
const badAuthLink = initialFragment.has('error') || initialQuery.has('error');
let initialLinkHandled = false;
let receivedAuthEvent = false;
function storedRecovery() { try { return sessionStorage.getItem('irontale-recovery-user'); } catch { return null; } }
function rememberRecovery(user) { try { if(user) sessionStorage.setItem('irontale-recovery-user',user.id); else sessionStorage.removeItem('irontale-recovery-user'); } catch {} }
const number = value => value !== null && value !== undefined && Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-US') : '—';
function el(tag, cls, value) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (value !== undefined) node.textContent = String(value);
  return node;
}
function notice(id, message = '', kind = '') {
  const node = byId(id);
  node.textContent = message;
  node.className = 'status' + (kind ? ' '+kind : '');
}
function clearWellness() {
  byId('wellnessUnavailable').hidden = true;
  try { window.IronTaleWellness?.clear(); }
  catch(error) { console.warn('Recovery panel could not be cleared.'); }
}
function mountWellness() {
  const owner = activeUser?.id, ticket = generation;
  if (!owner || recoveryMode) return;
  const unavailable = () => {
    if (activeUser?.id === owner && generation === ticket && !recoveryMode) {
      byId('wellnessUnavailable').hidden = false;
    }
  };
  try {
    if (typeof window.IronTaleWellness?.mount !== 'function') throw new Error('Recovery module unavailable.');
    Promise.resolve(window.IronTaleWellness.mount(db,owner)).catch(unavailable);
  } catch(error) { unavailable(); }
}
function show(screen) {
  if (screen !== 'dashboard') { clearWellness(); window.IronTalePanels.clear(false); }
  for (const s of screens) byId(s).hidden = s !== screen;
  byId('logout').hidden = !activeUser;
}
function safeError(error) {
  if (error && error.message) return String(error.message).slice(0,300);
  return 'Something went wrong. Please try again.';
}
function clearPrivate() {
  clearWellness();
  window.IronTalePanels.clear(true);
  for(const id of ['heroName','heroMeta','heroLevel','heroXp','heroGold','heroTime','heroStats','resources','spellList','progressList']) {
    byId(id).replaceChildren();
  }
  byId('createForm').reset();
  byId('recoveryForm').reset();
  byId('password').value = '';
  byId('email').value = '';
  notice('createStatus');
  notice('recoveryStatus');
  notice('authStatus');
  hydratedUser = null;
  renderPreview();
}
function setMode(mode) {
  authMode = mode;
  const signup = mode === 'signup', reset = mode === 'reset';
  byId('loginTab').setAttribute('aria-pressed',String(!signup && !reset));
  byId('signupTab').setAttribute('aria-pressed',String(signup));
  byId('authTitle').textContent = reset ? 'Reset your password' : signup ? 'Create your account' : 'Welcome back';
  byId('authSubmit').textContent = reset ? 'Send recovery email' : signup ? 'Create account' : 'Sign in';
  byId('passwordWrap').hidden = reset;
  byId('password').required = !reset;
  byId('password').minLength = signup ? 12 : 1;
  byId('password').autocomplete = signup ? 'new-password' : 'current-password';
  byId('password').value = '';
  byId('pwHint').hidden = !signup;
  byId('forgotBtn').hidden = reset;
  byId('backBtn').hidden = !reset;
  byId('resendBtn').hidden = reset;
  notice('authStatus');
}
function lockForm(form, busy) {
  for (const input of form.querySelectorAll('button,input')) input.disabled = busy;
}
async function runForm(form, status, action) {
  if (form.dataset.busy === '1') return;
  form.dataset.busy = '1';
  lockForm(form,true);
  notice(status);
  try { await action(); }
  catch (error) { notice(status,safeError(error),'error'); }
  finally { lockForm(form,false); delete form.dataset.busy; }
}
function renderStats(target, entries, includeXP = false) {
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < attributes.length; i++) {
    const stat = el('div','stat');
    stat.append(el('span','',abbreviations[i]),el('strong','',number(entries[i].value)));
    if(includeXP) stat.append(el('small','',number(entries[i].xp)+' XP'));
    fragment.append(stat);
  }
  byId(target).replaceChildren(fragment);
}
function selectedClass() {
  return document.querySelector('input[name="startingClass"]:checked')?.value || 'Adventurer';
}
function renderPreview() {
  renderStats('previewStats',classDefs[selectedClass()].stats.map(value=>({value})));
}
function createClassOptions() {
  const grid = byId('classGrid');
  for (const [name, def] of Object.entries(classDefs)) {
    const label = el('label','class-card');
    const radio = document.createElement('input');
    radio.type = 'radio'; radio.name = 'startingClass'; radio.value = name;
    radio.required = true; radio.checked = radio.defaultChecked = name === 'Warrior';
    radio.addEventListener('change',renderPreview);
    const text = el('span'); text.append(el('strong','',name),el('small','',def.desc));
    label.append(radio,text); grid.append(label);
  }
  renderPreview();
}
function renderResources(resource) {
  const nodes = [];
  const palette = ['#a3d6ae','#d7ae70','#71a6e1','#86c2b6','#b5a0da'];
  for (const [i,key] of ['hp','ap','mp','pp','sp'].entries()) {
    const row = el('div','bar-row');
    const max = Number(resource['max_'+key]), current=Number(resource[key]);
    const track = el('div','bar'), fill = el('i');
    fill.style.width = (max > 0 ? Math.max(0,Math.min(100,current/max*100)) : 0)+'%';
    fill.style.background = palette[i]; track.append(fill);
    row.append(el('strong','',key.toUpperCase()),track,el('span','',number(current)+' / '+number(max)));
    nodes.push(row);
  }
  byId('resources').replaceChildren(...nodes);
}
function renderSpells(learned) {
  if(!learned.length) { byId('spellList').replaceChildren(el('p','small','No learned abilities returned by the server.')); return; }
  byId('spellList').replaceChildren(...learned.map(entry => {
    const definition = entry.abilities || {};
    const node = el('div','entry');
    node.append(el('strong','', (definition.name || 'Unknown ability')+' · Rank '+(['','I','II','III','IV','V'][entry.rank] || entry.rank)),
      el('p','',definition.description || definition.category || 'Ability'),
      el('p','',number(entry.mastery_xp)+' mastery XP · '+number(entry.times_used)+' uses'));
    return node;
  }));
}
function renderProgress(entries) {
  if(!entries.length) { byId('progressList').replaceChildren(el('p','small','No verified progression recorded yet.')); return; }
  byId('progressList').replaceChildren(...entries.map(entry => {
    const node = el('div','entry');
    node.append(el('strong','',String(entry.activity_type).replaceAll('_',' ')+' · +'+number(entry.xp_awarded)+' XP'),
      el('p','',entry.source === 'real_life' ? 'Verified real-world activity' : 'In-game progression'));
    return node;
  }));
}
function displayCharacter(hero, attrs, resources, spells, progression) {
  byId('heroName').textContent = hero.name;
  byId('heroMeta').textContent = hero.race+' · '+hero.class;
  byId('heroLevel').textContent = 'Level '+number(hero.level);
  byId('heroXp').textContent = number(hero.xp);
  byId('heroGold').textContent = number(hero.gold);
  const minutes = Number(hero.campaign_minutes);
  byId('heroTime').textContent = 'Day '+number(hero.campaign_day)+' · '+String(Math.floor(minutes/60)%24).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
  renderStats('heroStats',attributes.map(a=>({value:attrs[a],xp:attrs[a+'_xp']})),true);
  renderResources(resources); renderSpells(spells); renderProgress(progression);
  show('dashboard');
  mountWellness();
  window.IronTalePanels.mount(db,hero,activeUser.id,loadCharacter);
}
function assertResult(result) {
  if (result.error) throw result.error;
  return result.data;
}
function fail(message) {
  byId('failedText').textContent = message;
  show('failed');
}
async function loadCharacter() {
  if (!activeUser || recoveryMode) return;
  const userId = activeUser.id, ticket = ++generation;
  const stillCurrent = () => generation === ticket && activeUser?.id === userId && !recoveryMode;
  hydratedUser = null;
  window.IronTalePanels.clear(false);
  show('loading');
  try {
    const hero = assertResult(await db.from('characters')
      .select('id,name,class,race,level,xp,gold,campaign_day,campaign_minutes')
      .eq('user_id',userId).maybeSingle());
    if(!stillCurrent()) return;
    if(!hero) {
      hydratedUser = userId;
      show('creation');
      return;
    }
    const [a,r,s,p] = await Promise.all([
      db.from('character_attributes').select('*').eq('character_id',hero.id).single(),
      db.from('character_resources').select('*').eq('character_id',hero.id).single(),
      db.from('character_abilities').select('rank,mastery_xp,times_used,abilities(name,description,category,rarity)').eq('character_id',hero.id),
      db.from('progression_events').select('source,activity_type,xp_awarded,created_at').eq('character_id',hero.id).order('created_at',{ascending:false}).limit(20)
    ]);
    if(!stillCurrent()) return;
    const attrs=assertResult(a), resources=assertResult(r), spells=assertResult(s), progress=assertResult(p);
    if (!attrs || !resources) throw new Error('Character data is incomplete. Please try again.');
    displayCharacter(hero,attrs,resources,spells || [],progress || []);
    hydratedUser = userId;
  } catch(error) {
    if(stillCurrent()) { clearPrivate(); fail(safeError(error)); }
  }
}
function authEvent(event, session) {
  receivedAuthEvent = true;
  const user = session?.user || null;
  const changed = (activeUser?.id || null) !== (user?.id || null);
  if(changed || event === 'SIGNED_OUT') { generation++; clearPrivate(); recoveryMode=false; }
  activeUser = user;
  if(event === 'SIGNED_OUT') rememberRecovery(null);
  if(user && (event === 'PASSWORD_RECOVERY' || (!initialLinkHandled && recoveryLink) || storedRecovery() === user.id)) { recoveryMode=true; rememberRecovery(user); }
  if(event === 'INITIAL_SESSION' || event==='PASSWORD_RECOVERY') initialLinkHandled=true;
  if(!user) {
    recoveryMode=false;
    show('guest');
    if(event === 'INITIAL_SESSION' && (badAuthLink || recoveryLink)) {
      notice('authStatus','This email link is invalid or expired. Request a new link.','error');
    }
    return;
  }
  if(recoveryMode) { generation++; show('recovery'); return; }
  if(changed || hydratedUser !== user.id) {
    show('loading');
    // Run database requests outside Supabase's synchronous auth callback.
    setTimeout(() => {
      if(activeUser?.id === user.id && !recoveryMode && hydratedUser !== user.id) loadCharacter();
    },0);
  }
}
async function begin() {
  try {
    if(!window.supabase?.createClient) throw new Error('The Supabase client did not load. Check your internet connection.');
    db = window.supabase.createClient(PROJECT_URL,PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'implicit'}});
    db.auth.onAuthStateChange(authEvent);
    booted = true;
    setTimeout(() => { if(!receivedAuthEvent) fail('Could not establish an authentication session. Please refresh and try again.'); },15000);
  } catch(error) { fail(safeError(error)); }
}
byId('loginTab').addEventListener('click',()=>setMode('login'));
byId('signupTab').addEventListener('click',()=>setMode('signup'));
byId('forgotBtn').addEventListener('click',()=>setMode('reset'));
byId('backBtn').addEventListener('click',()=>setMode('login'));
byId('authForm').addEventListener('submit',e=>{
  e.preventDefault();
  const email = byId('email').value.trim(), password = byId('password').value, mode=authMode;
  runForm(e.currentTarget,'authStatus',async()=>{
    if(mode==='reset') {
      assertResult(await db.auth.resetPasswordForEmail(email,{redirectTo:ACCOUNT_URL}));
      notice('authStatus','If eligible, your account will receive a password recovery email. Check your inbox.','success');
    } else if(mode==='signup') {
      if(password.length<12) throw new Error('Use at least 12 characters.');
      const data=assertResult(await db.auth.signUp({email,password,options:{emailRedirectTo:ACCOUNT_URL}}));
      byId('password').value='';
      if(!data.session) { setMode('login'); notice('authStatus','Check your inbox for the verification link before signing in.','success'); }
    } else {
      assertResult(await db.auth.signInWithPassword({email,password}));
      byId('password').value='';
    }
  });
});
byId('resendBtn').addEventListener('click',async()=>{
  const email=byId('email');
  if(!email.reportValidity()) return;
  const btn=byId('resendBtn'); btn.disabled=true;
  try {
    assertResult(await db.auth.resend({type:'signup',email:email.value.trim(),options:{emailRedirectTo:ACCOUNT_URL}}));
    notice('authStatus','If eligible, a new verification email will arrive shortly.','success');
  } catch(error) { notice('authStatus',safeError(error),'error'); }
  finally { btn.disabled=false; }
});
byId('recoveryForm').addEventListener('submit',e=>{
  e.preventDefault();
  const password=byId('newPassword').value, confirm=byId('confirmPassword').value;
  runForm(e.currentTarget,'recoveryStatus',async()=>{
    if(!activeUser || !recoveryMode) throw new Error('Open a valid password recovery link first.');
    if(password!==confirm) throw new Error('Passwords do not match.');
    if(password.length<12) throw new Error('Use at least 12 characters.');
    assertResult(await db.auth.updateUser({password}));
    byId('recoveryForm').reset();
    // End the recovery session. The user signs in again with their new password.
    assertResult(await db.auth.signOut());
    recoveryMode=false;
    setMode('login');
    notice('globalStatus','Password updated. Sign in with your new password.','success');
  });
});
byId('createForm').addEventListener('submit',e=>{
  e.preventDefault();
  const name=byId('characterName').value.trim(), cls=selectedClass();
  const owner=activeUser?.id;
  runForm(e.currentTarget,'createStatus',async()=>{
    if(!owner || recoveryMode) throw new Error('Sign in to create your character.');
    if(name.length<2 || name.length>30) throw new Error('Enter a name of 2–30 characters.');
    const result=await db.rpc('create_irontale_character',{p_name:name,p_class:cls});
    if(activeUser?.id!==owner || recoveryMode) return;
    if(result.error && !/character already exists/i.test(result.error.message||'')) throw result.error;
    await loadCharacter();
  });
});
byId('logout').addEventListener('click',async()=>{
  const btn=byId('logout'); btn.disabled=true; notice('globalStatus');
  try { assertResult(await db.auth.signOut()); setMode('login'); }
  catch(error){ notice('globalStatus',safeError(error),'error'); }
  finally{ btn.disabled=false; }
});
byId('refreshBtn').addEventListener('click',()=>loadCharacter());
byId('retryBtn').addEventListener('click',()=>{
  if(!booted || !receivedAuthEvent) { location.reload(); return; }
  if(activeUser && !recoveryMode) loadCharacter(); else show(activeUser?'recovery':'guest');
});
window.IronTalePanels.init(); createClassOptions(); setMode('login'); begin();

