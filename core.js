/* =====================================================================
   SchoolHub core: the rules for who can see and do what.
   The same file runs in two places:
   - on the site, for sample mode (no Google Sheet connected yet)
   - in Apps Script, pasted in as Core.gs next to Code.gs
   so the sample site and the real school behave the same way.
   ===================================================================== */

var SH_VERSION = '1.0';

/* Sheet tabs and their columns. Columns in SH_JSON hold lists or settings as text. */
var SH_COLS = {
  users:    ['id', 'name', 'email', 'role', 'rooms', 'status', 'pin', 'salt', 'token', 'tokenTs', 'mustChange', 'fails', 'lockUntil', 'joined', 'last', 'child', 'note', 'page', 'prefs'],
  rooms:    ['id', 'name', 'grade', 'color', 'ord'],
  posts:    ['id', 'uid', 'aud', 'room', 'grp', 'title', 'text', 'photo', 'ts', 'status', 'pinned'],
  comments: ['id', 'pid', 'uid', 'text', 'ts'],
  reacts:   ['id', 'pid', 'uid', 'r'],
  letters:  ['id', 'from', 'to', 'text', 'ts', 'shout'],
  msgs:     ['id', 'from', 'to', 'text', 'ts', 'read'],
  events:   ['id', 'title', 'date', 'time', 'end', 'where', 'aud', 'room', 'uid'],
  news:     ['id', 'title', 'text', 'aud', 'ts', 'until', 'uid'],
  tools:    ['id', 'name', 'url', 'cat', 'desc', 'roles', 'ord', 'hidden', 'signin'],
  groups:   ['id', 'name', 'desc', 'members', 'owner', 'ts']
};
var SH_JSON = { users: ['rooms', 'page', 'prefs'], tools: ['roles'], groups: ['members'] };
var SH_TABLES = Object.keys(SH_COLS);

var SH_ROLES = ['admin', 'lead', 'teacher', 'staff', 'family'];
var SH_STAFF = ['admin', 'lead', 'teacher', 'staff'];

/* Features a school can turn on or off (Admin, Features). */
var SH_FEATURES = [
  ['publicSite', 'Public school page', 'The page anyone sees before signing in: about, announcements, calendar, contact.'],
  ['staffFeed', 'Staff feed', 'Posts, photos and replies only staff can see.'],
  ['familyFeed', 'Family feed', 'School and classroom posts that signed-in families can read, react to and reply to.'],
  ['letters', 'Staff letters and shout-outs', 'Notes from one staff member to another. Shout-outs also show on the staff feed.'],
  ['pages', 'Staff pages', 'Each staff member decorates their own page: colour, banner, about me, favourites.'],
  ['groups', 'Collab groups', 'Small spaces for a team, grade level or committee to share plans and posts.'],
  ['messages', 'Family messages', 'Families send a message to the staff in their child\'s classroom.'],
  ['tools', 'Tool network', 'The school\'s list of tools and sites, shown to the roles you pick.'],
  ['calendar', 'Calendar', 'Events for the public, staff, families or one classroom.'],
  ['news', 'Announcements', 'Short notices at the top of dashes and the public page.'],
  ['directory', 'Staff directory', 'Staff and families can see who works in each classroom.']
];

/* What each role can do (Admin, Roles). */
var SH_PERMS = [
  ['postStaff', 'Post on the staff feed'],
  ['postFamily', 'Post to families'],
  ['approve', 'Approve posts and join requests'],
  ['people', 'Add people and give PINs'],
  ['rooms', 'Set up classrooms'],
  ['events', 'Add calendar events'],
  ['news', 'Post announcements'],
  ['toolsEdit', 'Edit the tool network'],
  ['settings', 'Change school settings and features']
];

function shDefaults() {
  return {
    name: 'Your School',
    tagline: 'A small private school where every learner belongs',
    logo: '',
    accent: '#1f4e79',
    accent2: '#e9a23b',
    font: 'classic',
    about: 'Tell families about your school here. Admins can tap this text to change it.',
    contact: { address: '123 School Street', phone: '(555) 555-0100', email: 'office@yourschool.org', hours: 'Mon–Fri 7:30–3:30' },
    roleNames: { admin: 'Admin', lead: 'Classroom Lead', teacher: 'Teacher', staff: 'Support Staff', family: 'Family' },
    features: { publicSite: true, staffFeed: true, familyFeed: true, letters: true, pages: true, groups: true, messages: true, tools: true, calendar: true, news: true, directory: true },
    perms: {
      admin:   { postStaff: true, postFamily: true, approve: true, people: true, rooms: true, events: true, news: true, toolsEdit: true, settings: true },
      lead:    { postStaff: true, postFamily: true, approve: true, people: true, rooms: false, events: true, news: true, toolsEdit: false, settings: false },
      teacher: { postStaff: true, postFamily: true, approve: false, people: false, rooms: false, events: true, news: false, toolsEdit: false, settings: false },
      staff:   { postStaff: true, postFamily: false, approve: false, people: false, rooms: false, events: false, news: false, toolsEdit: false, settings: false },
      family:  { postStaff: false, postFamily: false, approve: false, people: false, rooms: false, events: false, news: false, toolsEdit: false, settings: false }
    },
    approveFamilyPosts: true,
    approveStaffPosts: false,
    familyReplies: true,
    reactions: ['Like', 'Thank you', 'Celebrate', 'Love it'],
    emojiTabs: false,
    joinCode: '',
    toolCats: ['Classroom', 'Behavior & Data', 'SEL & Training', 'Operations', 'Families'],
    dash: {
      staff: ['today', 'news', 'approvals', 'inbox', 'tools', 'calendar', 'feed', 'letters', 'note'],
      family: ['today', 'news', 'feed', 'calendar', 'inbox', 'tools']
    }
  };
}

/* ---------------- small helpers ---------------- */
function shNow_(H) { return H.now(); }
function shStr_(v, n) { v = v == null ? '' : String(v); return n ? v.slice(0, n) : v; }
function shTrue_(v) { return v === true || v === 'TRUE' || v === 'true' || v === 1; }
function shFind_(list, id) { for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i]; return null; }
function shRemove_(db, t, test) { var before = db[t].length; db[t] = db[t].filter(function (r) { return !test(r); }); if (db[t].length !== before) db._dirty[t] = 1; }
function shTouch_(db, t) { db._dirty[t] = 1; }
function shIsStaff(u) { return !!u && SH_STAFF.indexOf(u.role) > -1; }
function shCan(db, u, perm) { if (!u) return false; var p = (db.settings.perms || {})[u.role] || {}; return u.role === 'admin' || shTrue_(p[perm]); }
function shOn(db, f) { return !!(db.settings.features || {})[f]; }
function shRooms_(u) { return Array.isArray(u && u.rooms) ? u.rooms.map(String) : []; }
function shShares_(a, b) { var B = shRooms_(b); return shRooms_(a).some(function (r) { return B.indexOf(r) > -1; }); }
function shPin_(H) { return String(100000 + Math.floor(H.rand() * 900000)); }
function shErr_(msg, extra) { var o = { ok: false, error: msg }; if (extra) for (var k in extra) o[k] = extra[k]; return o; }

/* What a person (or the public) is allowed to see of a post. */
function shSeesPost(db, u, p) {
  if (!u) return false;
  if (p.status === 'pending') return String(p.uid) === String(u.id) || shCan(db, u, 'approve');
  if (p.aud === 'staff') return shIsStaff(u) && shOn(db, 'staffFeed');
  if (p.aud === 'group') { var g = shFind_(db.groups, p.grp); return !!g && shIsStaff(u) && (u.role === 'admin' || (g.members || []).map(String).indexOf(String(u.id)) > -1); }
  if (p.aud === 'family') {
    if (!shOn(db, 'familyFeed')) return false;
    if (shIsStaff(u)) return true;
    return !p.room || p.room === 'all' || shRooms_(u).indexOf(String(p.room)) > -1;
  }
  return false;
}
function shSeesAud_(db, u, aud, room) {
  if (aud === 'public') return true;
  if (!u) return false;
  if (shIsStaff(u)) return true;
  if (aud === 'staff') return false;
  return !room || room === 'all' || shRooms_(u).indexOf(String(room)) > -1;
}

function shPublicUser_(db, u, viewer) {
  var o = { id: u.id, name: u.name, role: u.role, rooms: shRooms_(u), page: u.page || {}, status: u.status };
  if (viewer && (String(viewer.id) === String(u.id) || shCan(db, viewer, 'people'))) {
    o.email = u.email; o.child = u.child; o.note = u.note; o.joined = u.joined; o.last = u.last; o.mustChange = shTrue_(u.mustChange);
  } else if (viewer && shIsStaff(viewer) && shIsStaff(u)) { o.email = u.email; }
  if (viewer && String(viewer.id) === String(u.id)) o.prefs = u.prefs || {};
  return o;
}

function shPublicSettings_(db) {
  var s = db.settings, o = {};
  ['name', 'tagline', 'logo', 'accent', 'accent2', 'font', 'about', 'contact', 'roleNames', 'features', 'emojiTabs', 'toolCats', 'reactions', 'approveFamilyPosts', 'approveStaffPosts', 'familyReplies', 'dash'].forEach(function (k) { o[k] = s[k]; });
  o.needsCode = !!s.joinCode;
  return o;
}

/* Everything the public page needs: no sign-in. */
function shPublic(db) {
  var today = new Date().toISOString().slice(0, 10);
  return {
    ok: true,
    settings: shPublicSettings_(db),
    news: shOn(db, 'news') ? db.news.filter(function (n) { return n.aud === 'public' && (!n.until || n.until >= today); }) : [],
    events: shOn(db, 'calendar') ? db.events.filter(function (e) { return e.aud === 'public' && e.date >= today; }) : [],
    tools: shOn(db, 'tools') ? db.tools.filter(function (t) { return !shTrue_(t.hidden) && (t.roles || []).indexOf('public') > -1; }) : [],
    rooms: db.rooms.map(function (r) { return { id: r.id, name: r.name, grade: r.grade, color: r.color, ord: r.ord }; })
  };
}

/* Everything one signed-in person is allowed to see. */
function shView(db, me) {
  var staff = shIsStaff(me), today = new Date().toISOString().slice(0, 10);
  var posts = db.posts.filter(function (p) { return shSeesPost(db, me, p); });
  var pids = {}; posts.forEach(function (p) { pids[p.id] = 1; });
  /* Families see the staff in their classrooms in full, and just the name and role of anyone
     who wrote a post, reply or message they can see. They never see other families' details. */
  var seen = {};
  if (!staff) {
    posts.forEach(function (p) { seen[p.uid] = 1; });
    db.comments.forEach(function (c) { if (pids[c.pid]) seen[c.uid] = 1; });
    db.msgs.forEach(function (m) { if (String(m.to) === String(me.id) || String(m.from) === String(me.id)) { seen[m.from] = 1; seen[m.to] = 1; } });
  }
  var users = [];
  db.users.forEach(function (u) {
    if (String(u.id) === String(me.id)) users.push(shPublicUser_(db, u, me));
    else if (u.status === 'pending') { if (shCan(db, me, 'approve') || shCan(db, me, 'people')) users.push(shPublicUser_(db, u, me)); }
    else if (staff || (shIsStaff(u) && shShares_(me, u))) users.push(shPublicUser_(db, u, me));
    else if (seen[u.id]) users.push({ id: u.id, name: u.name, role: u.role, rooms: [], page: shIsStaff(u) ? { color: (u.page || {}).color, title: (u.page || {}).title } : {}, status: u.status, lite: true });
  });
  var out = {
    ok: true, version: SH_VERSION,
    me: shPublicUser_(db, me, me),
    settings: shPublicSettings_(db),
    users: users,
    rooms: db.rooms,
    posts: posts.map(function (p) { var c = {}; for (var k in p) c[k] = p[k]; c.hasPhoto = !!p.photo; if (c.photo && String(c.photo).indexOf('data:') !== 0) c.photo = ''; return c; }),
    comments: db.comments.filter(function (c) { return pids[c.pid]; }),
    reacts: db.reacts.filter(function (r) { return pids[r.pid]; }),
    letters: staff && shOn(db, 'letters') ? db.letters.filter(function (l) { return shTrue_(l.shout) || String(l.to) === String(me.id) || String(l.from) === String(me.id); }) : [],
    msgs: shOn(db, 'messages') ? db.msgs.filter(function (m) {
      if (String(m.from) === String(me.id) || String(m.to) === String(me.id)) return true;
      if (!staff) return false;
      if (me.role === 'admin') return true;
      var fam = shFind_(db.users, m.from); if (!fam || fam.role !== 'family') fam = shFind_(db.users, m.to);
      if (fam && fam.role === 'family' && shShares_(me, fam)) return true;
      return String(m.to).indexOf('room:') === 0 && shRooms_(me).indexOf(String(m.to).slice(5)) > -1;
    }) : [],
    events: shOn(db, 'calendar') ? db.events.filter(function (e) { return e.date >= today && shSeesAud_(db, me, e.aud, e.room); }) : [],
    news: shOn(db, 'news') ? db.news.filter(function (n) { return (!n.until || n.until >= today) && (n.aud === 'all' || shSeesAud_(db, me, n.aud, '')); }) : [],
    tools: shOn(db, 'tools') ? db.tools.filter(function (t) { return shCan(db, me, 'toolsEdit') || (!shTrue_(t.hidden) && ((t.roles || []).indexOf(me.role) > -1 || (t.roles || []).indexOf('public') > -1)); }) : [],
    groups: staff && shOn(db, 'groups') ? db.groups.filter(function (g) { return me.role === 'admin' || (g.members || []).map(String).indexOf(String(me.id)) > -1; }) : [],
    perms: {}
  };
  SH_PERMS.forEach(function (p) { out.perms[p[0]] = shCan(db, me, p[0]); });
  if (shCan(db, me, 'settings')) out.adminSettings = db.settings;
  if (db._pinFor) { out.pinFor = db._pinFor; }
  return out;
}

function shMe_(db, token, H) {
  if (!token) return null;
  for (var i = 0; i < db.users.length; i++) {
    var u = db.users[i];
    if (u.token && u.token === token && u.status === 'active') {
      if (H.now() - Number(u.tokenTs || 0) > 30 * 864e5) return null;
      return u;
    }
  }
  return null;
}

function shSetPin_(u, pin, H) { u.salt = H.uuid(); u.pin = H.hash(u.salt + ':' + pin); }

/* ---------------- the actions ---------------- */
function shHandle(db, b, H) {
  db._dirty = db._dirty || {};
  var a = b.action;
  if (a === 'public') return shPublic(db);

  if (a === 'join') {
    if (db.settings.joinCode && shStr_(b.code).trim() !== String(db.settings.joinCode)) return shErr_('That school code does not match. Ask the office for the code.');
    var email = shStr_(b.email, 120).trim().toLowerCase(), name = shStr_(b.name, 60).trim();
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return shErr_('Add your name and an email address.');
    if (db.users.some(function (u) { return String(u.email).toLowerCase() === email; })) return shErr_('That email already has an account or a request waiting. Ask the office for a new PIN.');
    db.users.push({ id: H.uuid(), name: name, email: email, role: b.as === 'family' ? 'family' : 'staff', rooms: b.room ? [String(b.room)] : [], status: 'pending', pin: '', salt: '', token: '', tokenTs: 0, mustChange: true, fails: 0, lockUntil: 0, joined: H.now(), last: 0, child: shStr_(b.child, 80), note: shStr_(b.note, 300), page: {}, prefs: {} });
    shTouch_(db, 'users');
    return { ok: true };
  }

  if (a === 'login') {
    var em = shStr_(b.email).trim().toLowerCase();
    var u = null; db.users.forEach(function (x) { if (String(x.email).toLowerCase() === em) u = x; });
    if (!u || !u.pin) return shErr_('That email and PIN do not match.');
    if (u.status !== 'active') return shErr_('Your account is waiting for the office to approve it.');
    if (Number(u.lockUntil || 0) > H.now()) return shErr_('Too many tries. Wait 15 minutes, or ask the office for a new PIN.');
    if (H.hash(u.salt + ':' + shStr_(b.pin).trim()) !== u.pin) {
      u.fails = Number(u.fails || 0) + 1; if (u.fails >= 5) { u.lockUntil = H.now() + 15 * 6e4; u.fails = 0; }
      shTouch_(db, 'users'); return shErr_('That email and PIN do not match.');
    }
    u.fails = 0; u.lockUntil = 0; u.token = H.uuid(); u.tokenTs = H.now(); u.last = H.now(); shTouch_(db, 'users');
    return { ok: true, token: u.token, mustChange: shTrue_(u.mustChange) };
  }

  var me = shMe_(db, b.token, H);
  if (!me) return shErr_('Please sign in again.', { signin: true });
  if (H.now() - Number(me.last || 0) > 6e4) { me.last = H.now(); shTouch_(db, 'users'); }
  var staff = shIsStaff(me), now = H.now(), id = function () { return H.uuid(); };

  switch (a) {
    case 'load': break;

    case 'signout': me.token = ''; shTouch_(db, 'users'); return { ok: true };

    case 'changePin': {
      var np = shStr_(b.pin).trim();
      if (!/^\d{4,8}$/.test(np)) return shErr_('Pick a PIN that is 4 to 8 numbers.');
      shSetPin_(me, np, H); me.mustChange = false; shTouch_(db, 'users'); break;
    }

    case 'savePrefs': me.prefs = b.prefs && typeof b.prefs === 'object' ? b.prefs : {}; shTouch_(db, 'users'); break;

    case 'savePage': {
      if (!staff) return shErr_('Only staff have pages.');
      var pg = b.page || {}, keep = {};
      ['color', 'banner', 'title', 'bio', 'faves', 'pattern'].forEach(function (k) { if (pg[k] != null) keep[k] = typeof pg[k] === 'string' ? shStr_(pg[k], 1200) : pg[k]; });
      me.page = keep; if (b.name) me.name = shStr_(b.name, 60); shTouch_(db, 'users'); break;
    }

    case 'post': {
      var aud = b.aud;
      if (aud === 'staff' && !(shOn(db, 'staffFeed') && shCan(db, me, 'postStaff'))) return shErr_('You cannot post on the staff feed.');
      if (aud === 'family' && !(shOn(db, 'familyFeed') && shCan(db, me, 'postFamily'))) return shErr_('You cannot post to families.');
      if (aud === 'group') { var g = shFind_(db.groups, b.grp); if (!g || !shSeesPost(db, me, { aud: 'group', grp: b.grp })) return shErr_('You are not in that group.'); }
      if (['staff', 'family', 'group'].indexOf(aud) < 0) return shErr_('Pick who the post is for.');
      if (aud === 'family' && b.room && b.room !== 'all' && me.role !== 'admin' && shRooms_(me).indexOf(String(b.room)) < 0 && !shCan(db, me, 'approve')) return shErr_('You can only post to your own classrooms.');
      var needs = (aud === 'family' && shTrue_(db.settings.approveFamilyPosts)) || (aud === 'staff' && shTrue_(db.settings.approveStaffPosts));
      var text = shStr_(b.text, 5000).trim(), photo = b.photo ? (H.savePhoto ? H.savePhoto(b.photo) : b.photo) : '';
      if (!text && !photo) return shErr_('Write something or add a photo.');
      if (b.id) {
        var ex = shFind_(db.posts, b.id);
        if (!ex || (String(ex.uid) !== String(me.id) && !shCan(db, me, 'approve'))) return shErr_('You can only change your own posts.');
        ex.title = shStr_(b.title, 140); ex.text = text; if (photo) ex.photo = photo; if (b.dropPhoto) ex.photo = '';
      } else {
        db.posts.push({ id: id(), uid: me.id, aud: aud, room: aud === 'family' ? shStr_(b.room || 'all') : '', grp: aud === 'group' ? shStr_(b.grp) : '', title: shStr_(b.title, 140), text: text, photo: photo, ts: now, status: needs && !shCan(db, me, 'approve') ? 'pending' : 'ok', pinned: false });
      }
      shTouch_(db, 'posts'); break;
    }

    case 'removePost': {
      var p = shFind_(db.posts, b.id);
      if (!p || (String(p.uid) !== String(me.id) && !shCan(db, me, 'approve'))) return shErr_('You can only remove your own posts.');
      shRemove_(db, 'posts', function (x) { return x.id === p.id; });
      shRemove_(db, 'comments', function (x) { return x.pid === p.id; });
      shRemove_(db, 'reacts', function (x) { return x.pid === p.id; });
      if (H.dropPhoto && p.photo) H.dropPhoto(p.photo);
      break;
    }

    case 'approvePost': {
      if (!shCan(db, me, 'approve')) return shErr_('Only approvers can do that.');
      (b.ids || [b.id]).forEach(function (pid) { var p2 = shFind_(db.posts, pid); if (p2) p2.status = 'ok'; });
      shTouch_(db, 'posts'); break;
    }

    case 'pinPost': {
      if (!shCan(db, me, 'approve')) return shErr_('Only approvers can pin posts.');
      var pp = shFind_(db.posts, b.id); if (pp) { pp.pinned = !shTrue_(pp.pinned); shTouch_(db, 'posts'); } break;
    }

    case 'react': {
      var rp = shFind_(db.posts, b.id);
      if (!rp || !shSeesPost(db, me, rp)) return shErr_('That post is gone.');
      var had = db.reacts.filter(function (r) { return r.pid === rp.id && String(r.uid) === String(me.id); })[0];
      shRemove_(db, 'reacts', function (r) { return r.pid === rp.id && String(r.uid) === String(me.id); });
      if (!had || had.r !== b.r) { db.reacts.push({ id: id(), pid: rp.id, uid: me.id, r: shStr_(b.r, 30) }); shTouch_(db, 'reacts'); }
      break;
    }

    case 'comment': {
      var cp = shFind_(db.posts, b.id);
      if (!cp || !shSeesPost(db, me, cp)) return shErr_('That post is gone.');
      if (!staff && !shTrue_(db.settings.familyReplies)) return shErr_('Replies from families are turned off.');
      var ct = shStr_(b.text, 1500).trim(); if (!ct) return shErr_('Write a reply first.');
      db.comments.push({ id: id(), pid: cp.id, uid: me.id, text: ct, ts: now }); shTouch_(db, 'comments'); break;
    }

    case 'removeComment': {
      var cc = shFind_(db.comments, b.id);
      if (!cc || (String(cc.uid) !== String(me.id) && !shCan(db, me, 'approve'))) return shErr_('You can only remove your own replies.');
      shRemove_(db, 'comments', function (x) { return x.id === cc.id; }); break;
    }

    case 'letter': {
      if (!staff || !shOn(db, 'letters')) return shErr_('Letters are for staff.');
      var to = shFind_(db.users, b.to); if (!to || !shIsStaff(to)) return shErr_('Pick who the letter is for.');
      var lt = shStr_(b.text, 3000).trim(); if (!lt) return shErr_('Write your letter first.');
      db.letters.push({ id: id(), from: me.id, to: to.id, text: lt, ts: now, shout: !!b.shout }); shTouch_(db, 'letters'); break;
    }

    case 'removeLetter': {
      var ll = shFind_(db.letters, b.id);
      if (!ll || (String(ll.from) !== String(me.id) && String(ll.to) !== String(me.id) && !shCan(db, me, 'approve'))) return shErr_('You cannot remove that letter.');
      shRemove_(db, 'letters', function (x) { return x.id === ll.id; }); break;
    }

    case 'message': {
      if (!shOn(db, 'messages')) return shErr_('Messages are turned off.');
      var mt = shStr_(b.text, 3000).trim(); if (!mt) return shErr_('Write your message first.');
      var dest = shStr_(b.to);
      if (!staff) {
        if (dest.indexOf('room:') === 0) { if (shRooms_(me).indexOf(dest.slice(5)) < 0) return shErr_('Pick your child\'s classroom.'); }
        else { var su = shFind_(db.users, dest); if (!su || !shIsStaff(su) || !shShares_(me, su)) return shErr_('Pick a staff member in your child\'s classroom.'); }
      } else {
        var fu = shFind_(db.users, dest); if (!fu) return shErr_('Pick who the message is for.');
      }
      db.msgs.push({ id: id(), from: me.id, to: dest, text: mt, ts: now, read: false }); shTouch_(db, 'msgs'); break;
    }

    case 'readMsgs': {
      (b.ids || []).forEach(function (mid) { var m = shFind_(db.msgs, mid); if (m && (String(m.to) === String(me.id) || (staff && String(m.to).indexOf('room:') === 0))) m.read = true; });
      shTouch_(db, 'msgs'); break;
    }

    case 'saveEvent': {
      if (!shCan(db, me, 'events')) return shErr_('You cannot add events.');
      var ev = b.event || {}, e = ev.id ? shFind_(db.events, ev.id) : null;
      if (!e) { e = { id: id(), uid: me.id }; db.events.push(e); }
      ['title', 'date', 'time', 'end', 'where', 'aud', 'room'].forEach(function (k) { e[k] = shStr_(ev[k], 300); });
      if (!e.title || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return shErr_('Add a title and a date.');
      shTouch_(db, 'events'); break;
    }
    case 'removeEvent': if (!shCan(db, me, 'events')) return shErr_('You cannot remove events.'); shRemove_(db, 'events', function (x) { return x.id === b.id; }); break;

    case 'saveNews': {
      if (!shCan(db, me, 'news')) return shErr_('You cannot post announcements.');
      var nn = b.news || {}, n = nn.id ? shFind_(db.news, nn.id) : null;
      if (!n) { n = { id: id(), uid: me.id, ts: now }; db.news.push(n); }
      ['title', 'text', 'aud', 'until'].forEach(function (k) { n[k] = shStr_(nn[k], 2000); });
      if (!n.title) return shErr_('Give the announcement a title.');
      shTouch_(db, 'news'); break;
    }
    case 'removeNews': if (!shCan(db, me, 'news')) return shErr_('You cannot remove announcements.'); shRemove_(db, 'news', function (x) { return x.id === b.id; }); break;

    case 'saveGroup': {
      if (!staff || !shOn(db, 'groups')) return shErr_('Groups are for staff.');
      var gg = b.group || {}, gr = gg.id ? shFind_(db.groups, gg.id) : null;
      if (gr && String(gr.owner) !== String(me.id) && me.role !== 'admin') return shErr_('Only the person who made the group can change it.');
      if (!gr) { gr = { id: id(), owner: me.id, ts: now }; db.groups.push(gr); }
      gr.name = shStr_(gg.name, 80) || 'New group'; gr.desc = shStr_(gg.desc, 400);
      var mem = (gg.members || []).map(String); if (mem.indexOf(String(me.id)) < 0 && String(gr.owner) === String(me.id)) mem.push(String(me.id));
      gr.members = mem; shTouch_(db, 'groups'); break;
    }
    case 'removeGroup': {
      var rg = shFind_(db.groups, b.id);
      if (!rg || (String(rg.owner) !== String(me.id) && me.role !== 'admin')) return shErr_('Only the person who made the group can remove it.');
      shRemove_(db, 'groups', function (x) { return x.id === rg.id; });
      shRemove_(db, 'posts', function (x) { return x.aud === 'group' && x.grp === rg.id; }); break;
    }

    case 'saveTools': {
      if (!shCan(db, me, 'toolsEdit')) return shErr_('You cannot edit the tool network.');
      db.tools = (b.tools || []).map(function (t, i) { return { id: t.id || id(), name: shStr_(t.name, 80), url: shStr_(t.url, 500), cat: shStr_(t.cat, 60), desc: shStr_(t.desc, 400), roles: Array.isArray(t.roles) ? t.roles : [], ord: i, hidden: !!t.hidden, signin: !!t.signin }; });
      shTouch_(db, 'tools'); break;
    }

    case 'saveRooms': {
      if (!shCan(db, me, 'rooms')) return shErr_('You cannot set up classrooms.');
      db.rooms = (b.rooms || []).map(function (r, i) { return { id: r.id || id(), name: shStr_(r.name, 60) || 'Room', grade: shStr_(r.grade, 40), color: shStr_(r.color, 20), ord: i }; });
      shTouch_(db, 'rooms'); break;
    }

    case 'saveSettings': {
      if (!shCan(db, me, 'settings')) return shErr_('Only admins can change school settings.');
      var s = b.settings || {}, cur = db.settings;
      ['name', 'tagline', 'logo', 'accent', 'accent2', 'font', 'about', 'joinCode'].forEach(function (k) { if (s[k] != null) cur[k] = shStr_(s[k], 4000); });
      ['contact', 'roleNames', 'features', 'perms', 'dash'].forEach(function (k) { if (s[k] && typeof s[k] === 'object') cur[k] = s[k]; });
      ['reactions', 'toolCats'].forEach(function (k) { if (Array.isArray(s[k])) cur[k] = s[k].map(function (x) { return shStr_(x, 40); }).filter(String); });
      ['approveFamilyPosts', 'approveStaffPosts', 'familyReplies', 'emojiTabs'].forEach(function (k) { if (s[k] != null) cur[k] = !!s[k]; });
      cur.perms.admin = shDefaults().perms.admin;
      db._dirty.settings = 1; break;
    }

    case 'savePerson': {
      var pr = b.person || {}, tgt = pr.id ? shFind_(db.users, pr.id) : null;
      var canPeople = shCan(db, me, 'people');
      if (!canPeople && !(tgt && tgt.status === 'pending' && shCan(db, me, 'approve'))) return shErr_('You cannot change people.');
      var newRole = SH_ROLES.indexOf(pr.role) > -1 ? pr.role : (tgt ? tgt.role : 'staff');
      if (me.role !== 'admin' && (newRole === 'admin' || (tgt && tgt.role === 'admin'))) return shErr_('Only an admin can make or change an admin.');
      if (me.role !== 'admin' && newRole === 'lead' && (!tgt || tgt.role !== 'lead')) return shErr_('Only an admin can make someone a classroom lead.');
      if (!tgt) {
        var pe = shStr_(pr.email, 120).trim().toLowerCase();
        if (!pe || db.users.some(function (u) { return String(u.email).toLowerCase() === pe; })) return shErr_('Add an email that is not already used.');
        tgt = { id: id(), email: pe, status: 'active', joined: now, last: 0, page: {}, prefs: {}, fails: 0, lockUntil: 0, token: '', tokenTs: 0, note: '' };
        db.users.push(tgt); pr.newPin = true;
      }
      tgt.name = shStr_(pr.name, 60) || tgt.name || 'New person'; tgt.role = newRole;
      if (pr.email) { var ne = shStr_(pr.email, 120).trim().toLowerCase(); if (!db.users.some(function (u) { return u !== tgt && String(u.email).toLowerCase() === ne; })) tgt.email = ne; }
      if (Array.isArray(pr.rooms)) tgt.rooms = pr.rooms.map(String);
      if (pr.child != null) tgt.child = shStr_(pr.child, 80);
      if (pr.newPin || pr.approve) { var pin = shPin_(H); shSetPin_(tgt, pin, H); tgt.mustChange = true; tgt.token = ''; tgt.status = 'active'; db._pinFor = { id: tgt.id, name: tgt.name, email: tgt.email, pin: pin }; }
      shTouch_(db, 'users'); break;
    }

    case 'removePerson': {
      var rm = shFind_(db.users, b.id);
      if (!rm) break;
      if (!shCan(db, me, 'people') && !(rm.status === 'pending' && shCan(db, me, 'approve'))) return shErr_('You cannot remove people.');
      if (rm.role === 'admin' && me.role !== 'admin') return shErr_('Only an admin can remove an admin.');
      if (String(rm.id) === String(me.id)) return shErr_('You cannot remove yourself.');
      var gone = rm.id, theirPosts = db.posts.filter(function (p) { return String(p.uid) === String(gone); }).map(function (p) { return p.id; });
      if (H.dropPhoto) db.posts.forEach(function (p) { if (String(p.uid) === String(gone) && p.photo) H.dropPhoto(p.photo); });
      shRemove_(db, 'users', function (x) { return String(x.id) === String(gone); });
      shRemove_(db, 'posts', function (x) { return String(x.uid) === String(gone); });
      shRemove_(db, 'comments', function (x) { return String(x.uid) === String(gone) || theirPosts.indexOf(x.pid) > -1; });
      shRemove_(db, 'reacts', function (x) { return String(x.uid) === String(gone) || theirPosts.indexOf(x.pid) > -1; });
      shRemove_(db, 'letters', function (x) { return String(x.from) === String(gone) || String(x.to) === String(gone); });
      shRemove_(db, 'msgs', function (x) { return String(x.from) === String(gone) || String(x.to) === String(gone); });
      db.groups.forEach(function (g) { g.members = (g.members || []).filter(function (m) { return String(m) !== String(gone); }); }); shTouch_(db, 'groups');
      break;
    }

    case 'photo': {
      var ph = shFind_(db.posts, b.id);
      if (!ph || !shSeesPost(db, me, ph) || !ph.photo) return shErr_('No photo.');
      return { ok: true, id: ph.id, data: H.readPhoto ? H.readPhoto(ph.photo) : ph.photo };
    }

    default: return shErr_('Unknown action: ' + a);
  }
  var meNow = shFind_(db.users, me.id);
  if (!meNow) return shErr_('Please sign in again.', { signin: true });
  var v = shView(db, meNow); delete db._pinFor; return v;
}

if (typeof module !== 'undefined') module.exports = { shHandle: shHandle, shDefaults: shDefaults, SH_COLS: SH_COLS, SH_JSON: SH_JSON, SH_TABLES: SH_TABLES };
