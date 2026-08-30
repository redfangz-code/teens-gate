import express from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import Database from 'better-sqlite3';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {WebSocketServer} from 'ws';
import {URL} from 'node:url';
import fs from 'node:fs';
import multer from 'multer';

const __dirname=path.dirname(fileURLToPath(import.meta.url));
const app=express();
const httpServer=createServer(app);
const PORT=process.env.PORT||3000;
const JWT_SECRET=process.env.JWT_SECRET||'CHANGE_THIS_IN_PRODUCTION';
const db=new Database(path.join(__dirname,'teensgate.db'));
const uploadDir=path.join(__dirname,'uploads');
const stickerDir=path.join(__dirname,'stickers');
fs.mkdirSync(uploadDir,{recursive:true});
fs.mkdirSync(stickerDir,{recursive:true});
const storage=multer.diskStorage({destination:uploadDir,filename:(req,file,cb)=>{const ext=path.extname(file.originalname).slice(0,12);cb(null,`${Date.now()}-${Math.random().toString(36).slice(2,10)}${ext}`)}});
const upload=multer({storage,limits:{fileSize:25*1024*1024}});
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
 id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
 password_hash TEXT NOT NULL, age INTEGER NOT NULL CHECK(age BETWEEN 13 AND 17),
 bio TEXT NOT NULL DEFAULT '', avatar TEXT NOT NULL DEFAULT '🌙', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS skills(
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '✨', description TEXT NOT NULL, progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
 UNIQUE(user_id,name)
);
CREATE TABLE IF NOT EXISTS projects(
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title TEXT NOT NULL, tag TEXT NOT NULL, description TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS conversations(
 id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL CHECK(type IN ('person','group')), name TEXT, icon TEXT NOT NULL DEFAULT '💬', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS conversation_members(
 conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role TEXT NOT NULL DEFAULT 'member', PRIMARY KEY(conversation_id,user_id)
);
CREATE TABLE IF NOT EXISTS messages(
 id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 attachment_url TEXT, attachment_name TEXT, attachment_size INTEGER, attachment_mime TEXT, sticker_url TEXT
);
CREATE TABLE IF NOT EXISTS posts(
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 5000), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS post_likes(post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(post_id,user_id));
CREATE TABLE IF NOT EXISTS comments(
 id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 1000), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS notifications(
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 type TEXT NOT NULL, text TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS reports(
 id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 reported_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, reported_post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
 reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS blocks(
 blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 PRIMARY KEY(blocker_id,blocked_id)
);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS follows(follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(follower_id,following_id));
CREATE TABLE IF NOT EXISTS saved_posts(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,PRIMARY KEY(user_id,post_id));
CREATE TABLE IF NOT EXISTS xp_events(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,amount INTEGER NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS badges(id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT UNIQUE NOT NULL,name TEXT NOT NULL,description TEXT NOT NULL,icon TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS user_badges(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,badge_id INTEGER NOT NULL REFERENCES badges(id) ON DELETE CASCADE,earned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(user_id,badge_id));
CREATE TABLE IF NOT EXISTS challenges(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,category TEXT NOT NULL,description TEXT NOT NULL,xp INTEGER NOT NULL DEFAULT 50,deadline TEXT);
CREATE TABLE IF NOT EXISTS challenge_progress(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,completed INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,challenge_id));
CREATE TABLE IF NOT EXISTS skill_nodes(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,category TEXT NOT NULL,description TEXT NOT NULL,prerequisite_id INTEGER REFERENCES skill_nodes(id),xp INTEGER NOT NULL DEFAULT 50);
CREATE TABLE IF NOT EXISTS learning_rooms(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,skill TEXT NOT NULL,description TEXT NOT NULL,created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS room_members(room_id INTEGER NOT NULL REFERENCES learning_rooms(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(room_id,user_id));
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,description TEXT NOT NULL,starts_at TEXT NOT NULL,host_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS event_members(event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(event_id,user_id));
CREATE TABLE IF NOT EXISTS vault_items(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,title TEXT NOT NULL,type TEXT NOT NULL,content TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS project_tasks(id INTEGER PRIMARY KEY AUTOINCREMENT,project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,title TEXT NOT NULL,done INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS project_members(project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,role TEXT NOT NULL DEFAULT 'member',PRIMARY KEY(project_id,user_id));
CREATE TABLE IF NOT EXISTS project_updates(id INTEGER PRIMARY KEY AUTOINCREMENT,project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,body TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS resources(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,category TEXT NOT NULL,url TEXT NOT NULL,description TEXT NOT NULL,created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS competitions(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,category TEXT NOT NULL,description TEXT NOT NULL,starts_at TEXT NOT NULL,ends_at TEXT NOT NULL,created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS competition_members(competition_id INTEGER NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(competition_id,user_id));
CREATE TABLE IF NOT EXISTS user_settings(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,dm_policy TEXT NOT NULL DEFAULT 'members',profile_visibility TEXT NOT NULL DEFAULT 'community');
CREATE TABLE IF NOT EXISTS mentor_requests(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,skill TEXT NOT NULL,goal TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS mentor_interests(request_id INTEGER NOT NULL REFERENCES mentor_requests(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(request_id,user_id));
`);

// Lightweight migrations for databases created by earlier Teens Gate versions.
for(const col of ["theme TEXT NOT NULL DEFAULT 'midnight'","favorites TEXT NOT NULL DEFAULT ''"]){try{db.exec(`ALTER TABLE users ADD COLUMN ${col}`)}catch{}}
for(const col of ['attachment_url TEXT','attachment_name TEXT','attachment_size INTEGER','attachment_mime TEXT','sticker_url TEXT']){try{db.exec(`ALTER TABLE messages ADD COLUMN ${col}`)}catch{}}

app.use(express.json({limit:'100kb'}));
app.use(express.static(path.join(__dirname,'public')));
app.get('/api/uploads/:file',auth,(req,res)=>{const name=path.basename(req.params.file);const file=path.join(uploadDir,name);if(!fs.existsSync(file))return res.status(404).end();res.download(file,name)});
app.use('/stickers',express.static(stickerDir,{fallthrough:false}));
const authLimiter=rateLimit({windowMs:15*60*1000,max:40,standardHeaders:true,legacyHeaders:false});
const messageLimiter=rateLimit({windowMs:60*1000,max:60,standardHeaders:true,legacyHeaders:false});

function cleanUsername(v){return String(v||'').trim().replace(/\s+/g,' ')}
function sign(user){return jwt.sign({id:user.id},JWT_SECRET,{expiresIn:'7d'})}
function auth(req,res,next){
 const h=req.headers.authorization||''; const token=h.startsWith('Bearer ')?h.slice(7):null;
 if(!token)return res.status(401).json({error:'Authentication required'});
 try{req.user=jwt.verify(token,JWT_SECRET);next()}catch{return res.status(401).json({error:'Session expired'})}
}
function publicUser(id){return db.prepare('SELECT id,username,bio,avatar,theme,favorites FROM users WHERE id=?').get(id)}
function notify(userId,type,text){db.prepare('INSERT INTO notifications(user_id,type,text) VALUES(?,?,?)').run(userId,type,text)}
function isBlocked(a,b){return !!db.prepare('SELECT 1 FROM blocks WHERE blocker_id=? AND blocked_id=?').get(a,b)||!!db.prepare('SELECT 1 FROM blocks WHERE blocker_id=? AND blocked_id=?').get(b,a)}
function ensureSeed(userId){
 const count=db.prepare('SELECT COUNT(*) c FROM skills WHERE user_id=?').get(userId).c;
 if(!count){const ins=db.prepare('INSERT INTO skills(user_id,name,icon,description,progress) VALUES(?,?,?,?,?)');[['Coding','💻','Build websites, apps and software.',75],['Design','🎨','Create interfaces, graphics and visual ideas.',55],['Cryptography','🔐','Explore how information can be protected.',30],['Psychology','🧠','Explore human behavior and thinking.',20],['Astronomy','🌌','Learn about stars, planets and space.',15],['Languages','🌍','Learn and practice new languages.',40]].forEach(x=>ins.run(userId,...x));}
}


const badgeSeed=[['first-project','Project Builder','Created your first project.','🚀'],['first-post','Community Voice','Published your first post.','🗣️'],['skill-explorer','Skill Explorer','Added your first skill.','🧩'],['challenge-complete','Challenge Accepted','Completed a challenge.','🏆'],['community-helper','Community Helper','Helped build the community.','🤝']];
const badgeInsert=db.prepare('INSERT OR IGNORE INTO badges(code,name,description,icon) VALUES(?,?,?,?)'); badgeSeed.forEach(b=>badgeInsert.run(...b));
const challengeSeed=[['Build a tiny webpage','Coding','Create a one-page website and share what you learned.',100],['Cipher Quest','Cryptography','Solve a simple substitution-cipher puzzle and explain your reasoning.',100],['Space Notes','Astronomy','Write five interesting facts about a space object.',75],['Language Sprint','Languages','Practice 20 useful phrases in a language you are learning.',75],['Design Remix','Design','Redesign a simple interface and explain two design choices.',100]];
const challengeInsert=db.prepare('INSERT INTO challenges(title,category,description,xp) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM challenges WHERE title=?)'); challengeSeed.forEach(c=>challengeInsert.run(c[0],c[1],c[2],c[3],c[0]));
const nodeSeed=[['HTML','Coding','Structure web pages.',null,50],['CSS','Coding','Style and layout web pages.',1,75],['JavaScript','Coding','Add behavior and interactivity.',2,100],['Python','Coding','Learn programming fundamentals.',null,100],['Cryptography','Security','Study ciphers and information protection.',null,100],['Astronomy','Science','Explore stars, planets and space.',null,75],['Psychology','Knowledge','Explore human behavior and thinking.',null,75],['Japanese','Languages','Learn Japanese language skills.',null,75]]
const nodeInsert=db.prepare('INSERT INTO skill_nodes(name,category,description,prerequisite_id,xp) SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM skill_nodes WHERE name=?)'); nodeSeed.forEach(n=>nodeInsert.run(n[0],n[1],n[2],n[3],n[4],n[0]));

app.post('/api/auth/register',authLimiter,async(req,res)=>{
 const username=cleanUsername(req.body.username), password=String(req.body.password||''), age=Number(req.body.age);
 if(!/^[A-Za-z0-9_]{3,20}$/.test(username))return res.status(400).json({error:'Username must be 3–20 letters, numbers or underscores.'});
 if(!Number.isInteger(age)||age<13||age>17)return res.status(400).json({error:'Teens Gate accounts are for ages 13–17.'});
 if(password.length<8)return res.status(400).json({error:'Password must be at least 8 characters.'});
 try{
  const hash=await bcrypt.hash(password,12);
  const info=db.prepare('INSERT INTO users(username,password_hash,age,bio) VALUES(?,?,?,?)').run(username,hash,age,'Learning, building and exploring.');
  ensureSeed(info.lastInsertRowid); const user=publicUser(info.lastInsertRowid);
  res.status(201).json({token:sign({id:user.id}),user});
 }catch(e){res.status(e.code==='SQLITE_CONSTRAINT_UNIQUE'?409:400).json({error:'That username is already taken.'})}
});
app.post('/api/auth/login',authLimiter,async(req,res)=>{
 const username=cleanUsername(req.body.username), password=String(req.body.password||'');
 const row=db.prepare('SELECT * FROM users WHERE username=? COLLATE NOCASE').get(username);
 if(!row||!(await bcrypt.compare(password,row.password_hash)))return res.status(401).json({error:'Invalid username or password.'});
 ensureSeed(row.id);res.json({token:sign(row),user:publicUser(row.id)});
});
app.get('/api/me',auth,(req,res)=>res.json({user:publicUser(req.user.id)}));
app.patch('/api/me',auth,(req,res)=>{
 const bio=String(req.body.bio??'').trim().slice(0,500), avatar=String(req.body.avatar??'🌙').slice(0,4), theme=String(req.body.theme??'midnight').slice(0,30), favorites=String(req.body.favorites??'').trim().slice(0,300);
 try{db.prepare('UPDATE users SET bio=?,avatar=?,theme=?,favorites=? WHERE id=?').run(bio,avatar,theme,favorites,req.user.id)}catch{db.prepare('UPDATE users SET bio=?,avatar=? WHERE id=?').run(bio,avatar,req.user.id)}res.json({user:publicUser(req.user.id)});
});
app.get('/api/safety',auth,(req,res)=>res.json(db.prepare('SELECT dm_policy,profile_visibility FROM user_settings WHERE user_id=?').get(req.user.id)||{dm_policy:'members',profile_visibility:'community'}));
app.patch('/api/safety',auth,(req,res)=>{const dm=String(req.body.dm_policy||'members'),vis=String(req.body.profile_visibility||'community');if(!['members','nobody'].includes(dm)||!['community','private'].includes(vis))return res.status(400).json({error:'Invalid privacy setting'});db.prepare('INSERT INTO user_settings(user_id,dm_policy,profile_visibility) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET dm_policy=excluded.dm_policy,profile_visibility=excluded.profile_visibility').run(req.user.id,dm,vis);res.json({dm_policy:dm,profile_visibility:vis});});

app.get('/api/skills',auth,(req,res)=>res.json(db.prepare('SELECT * FROM skills WHERE user_id=? ORDER BY id').all(req.user.id)));
app.post('/api/skills',auth,(req,res)=>{
 const name=String(req.body.name||'').trim().slice(0,80), description=String(req.body.description||'').trim().slice(0,300), icon=String(req.body.icon||'✨').slice(0,4);
 if(!name||!description)return res.status(400).json({error:'Skill name and description are required.'});
 try{const x=db.prepare('INSERT INTO skills(user_id,name,icon,description) VALUES(?,?,?,?)').run(req.user.id,name,icon,description);addXP(req.user.id,20,'Added a skill');awardBadge(req.user.id,'skill-explorer');res.status(201).json(db.prepare('SELECT * FROM skills WHERE id=?').get(x.lastInsertRowid))}catch{res.status(409).json({error:'You already have this skill.'})}
});
app.patch('/api/skills/:id/progress',auth,(req,res)=>{
 const row=db.prepare('SELECT * FROM skills WHERE id=? AND user_id=?').get(req.params.id,req.user.id);if(!row)return res.status(404).json({error:'Skill not found'});
 const progress=Math.min(100,Math.max(0,Number(row.progress)+(Number(req.body.delta)||10)));db.prepare('UPDATE skills SET progress=? WHERE id=?').run(progress,row.id);res.json(db.prepare('SELECT * FROM skills WHERE id=?').get(row.id));
});

app.get('/api/projects',auth,(req,res)=>res.json(db.prepare(`SELECT p.id,p.title,p.tag,p.description,p.created_at,u.username owner,u.id owner_id FROM projects p JOIN users u ON u.id=p.user_id WHERE NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=? AND b.blocked_id=p.user_id) OR (b.blocker_id=p.user_id AND b.blocked_id=?)) ORDER BY p.id DESC`).all(req.user.id,req.user.id)));
app.post('/api/projects',auth,(req,res)=>{const title=String(req.body.title||'').trim().slice(0,120),tag=String(req.body.tag||'').trim().slice(0,40).toUpperCase(),description=String(req.body.description||'').trim().slice(0,1000);if(!title||!tag||!description)return res.status(400).json({error:'Complete all project fields.'});const x=db.prepare('INSERT INTO projects(user_id,title,tag,description) VALUES(?,?,?,?)').run(req.user.id,title,tag,description);addXP(req.user.id,50,'Created a project');awardBadge(req.user.id,'first-project');res.status(201).json({id:x.lastInsertRowid,title,tag,description,owner:'You',owner_id:req.user.id})});
app.delete('/api/projects/:id',auth,(req,res)=>{const x=db.prepare('DELETE FROM projects WHERE id=? AND user_id=?').run(req.params.id,req.user.id);if(!x.changes)return res.status(404).json({error:'Project not found'});res.status(204).end()});

app.get('/api/discover',auth,(req,res)=>{
 const q=String(req.query.q||'').trim();const like=`%${q}%`;
 const rows=db.prepare(`SELECT id,username,bio,avatar FROM users u WHERE u.id<>? AND (u.username LIKE ? OR u.bio LIKE ?) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=? AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=?)) ORDER BY u.id DESC LIMIT 50`).all(req.user.id,like,like,req.user.id,req.user.id);
 const skills=db.prepare('SELECT user_id,name,icon FROM skills WHERE user_id IN ('+rows.map(()=>'?').join(',')+')').all(...rows.map(x=>x.id));
 res.json(rows.map(u=>({...u,skills:skills.filter(s=>s.user_id===u.id).slice(0,5)})));
});

function directConversation(a,b){
 if(a===b||isBlocked(a,b))return null;
 const rows=db.prepare(`SELECT c.id FROM conversations c JOIN conversation_members m1 ON m1.conversation_id=c.id AND m1.user_id=? JOIN conversation_members m2 ON m2.conversation_id=c.id AND m2.user_id=? WHERE c.type='person' LIMIT 1`).get(a,b);
 if(rows)return rows.id;
 const x=db.prepare('INSERT INTO conversations(type,name,icon) VALUES(\'person\',?,?)').run(publicUser(b).username,'💬');
 const id=x.lastInsertRowid;const ins=db.prepare('INSERT INTO conversation_members(conversation_id,user_id,role) VALUES(?,?,?)');ins.run(id,a,'member');ins.run(id,b,'member');return id;
}
app.get('/api/conversations',auth,(req,res)=>{
 const cs=db.prepare(`SELECT c.id,c.type,c.name,c.icon,MAX(m.created_at) last_at,(SELECT body FROM messages m2 WHERE m2.id=(SELECT MAX(id) FROM messages WHERE conversation_id=c.id)) last_message FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id LEFT JOIN messages m ON m.conversation_id=c.id WHERE cm.user_id=? GROUP BY c.id ORDER BY COALESCE(last_at,c.created_at) DESC`).all(req.user.id);
 const members=db.prepare(`SELECT cm.conversation_id,u.id,u.username,u.avatar FROM conversation_members cm JOIN users u ON u.id=cm.user_id WHERE cm.conversation_id IN (${cs.map(()=>'?').join(',')||'NULL'})`).all(...cs.map(c=>c.id));
 res.json(cs.map(c=>({...c,members:members.filter(m=>m.conversation_id===c.id)})));
});
app.post('/api/conversations/direct',auth,(req,res)=>{const target=Number(req.body.user_id);const u=publicUser(target);if(!u||target===req.user.id)return res.status(400).json({error:'Invalid user'});if(isBlocked(req.user.id,target))return res.status(403).json({error:'Messaging is unavailable for this user.'});const id=directConversation(req.user.id,target);res.status(201).json(db.prepare('SELECT id,type,name,icon FROM conversations WHERE id=?').get(id))});
app.post('/api/conversations/group',auth,(req,res)=>{
 const name=String(req.body.name||'').trim().slice(0,80), ids=[...new Set((Array.isArray(req.body.member_ids)?req.body.member_ids:[]).map(Number).filter(Boolean))].filter(id=>id!==req.user.id).slice(0,30);
 if(!name)return res.status(400).json({error:'Group name is required.'});
 const valid=ids.filter(id=>publicUser(id)&&!isBlocked(req.user.id,id));const tx=db.transaction(()=>{const x=db.prepare('INSERT INTO conversations(type,name,icon) VALUES(\'group\',?,\'👥\')').run(name);const ins=db.prepare('INSERT INTO conversation_members(conversation_id,user_id,role) VALUES(?,?,?)');ins.run(x.lastInsertRowid,req.user.id,'admin');valid.forEach(id=>ins.run(x.lastInsertRowid,id,'member'));db.prepare('INSERT INTO messages(conversation_id,sender_id,body) VALUES(?,?,?)').run(x.lastInsertRowid,req.user.id,'Group created.');valid.forEach(id=>notify(id,'group',`You were added to ${name}.`));return x.lastInsertRowid});const id=tx();res.status(201).json({id,name,type:'group',icon:'👥'});
});
app.get('/api/conversations/:id/messages',auth,(req,res)=>{const c=db.prepare('SELECT c.* FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id WHERE c.id=? AND cm.user_id=?').get(req.params.id,req.user.id);if(!c)return res.status(404).json({error:'Conversation not found'});res.json(db.prepare(`SELECT m.id,m.body,m.created_at,m.sender_id,u.username,m.attachment_url,m.attachment_name,m.attachment_size,m.attachment_mime,m.sticker_url FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.conversation_id=? ORDER BY m.id ASC LIMIT 200`).all(c.id))});
function saveMessage(req,res,c,body,file,stickerUrl=null){const clean=String(body||'').trim().slice(0,2000);if(!clean&&!file&&!stickerUrl)return res.status(400).json({error:'Message, file or sticker required.'});const x=db.prepare('INSERT INTO messages(conversation_id,sender_id,body,attachment_url,attachment_name,attachment_size,attachment_mime,sticker_url) VALUES(?,?,?,?,?,?,?,?)').run(c.id,req.user.id,clean||'📎',file?`/api/uploads/${file.filename}`:null,file?.originalname||null,file?.size||null,file?.mimetype||null,stickerUrl);const members=db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id=? AND user_id<>?').all(c.id,req.user.id);members.forEach(m=>notify(m.user_id,'message',`New message in ${c.name||'a conversation'}.`));res.status(201).json(db.prepare(`SELECT m.id,m.body,m.created_at,m.sender_id,u.username,m.attachment_url,m.attachment_name,m.attachment_size,m.attachment_mime,m.sticker_url FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.id=?`).get(x.lastInsertRowid))}
app.post('/api/conversations/:id/messages',auth,messageLimiter,(req,res)=>{const body=String(req.body.body||'').trim().slice(0,2000);const c=db.prepare('SELECT c.* FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id WHERE c.id=? AND cm.user_id=?').get(req.params.id,req.user.id);if(!c)return res.status(404).json({error:'Conversation not found'});saveMessage(req,res,c,body,null)});
app.post('/api/conversations/:id/messages/file',auth,messageLimiter,upload.single('file'),(req,res)=>{const c=db.prepare('SELECT c.* FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id WHERE c.id=? AND cm.user_id=?').get(req.params.id,req.user.id);if(!c)return res.status(404).json({error:'Conversation not found'});try{saveMessage(req,res,c,req.body.body,req.file)}catch(e){if(req.file)try{fs.unlinkSync(req.file.path)}catch{};res.status(400).json({error:'Unable to upload that file.'})}});
app.post('/api/stickers',auth,upload.single('sticker'),(req,res)=>{if(!req.file)return res.status(400).json({error:'Sticker image required.'});if(!/^image\/(png|jpeg|webp|gif)$/.test(req.file.mimetype)){try{fs.unlinkSync(req.file.path)}catch{};return res.status(400).json({error:'Stickers must be PNG, JPEG, WEBP or GIF images.'})}const dest=path.join(stickerDir,req.file.filename);fs.renameSync(req.file.path,dest);res.status(201).json({url:`/stickers/${req.file.filename}`,name:req.file.originalname})});
app.post('/api/conversations/:id/sticker',auth,messageLimiter,(req,res)=>{const c=db.prepare('SELECT c.* FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id WHERE c.id=? AND cm.user_id=?').get(req.params.id,req.user.id);if(!c)return res.status(404).json({error:'Conversation not found'});const url=String(req.body.url||'').trim();if(!url.startsWith('/stickers/'))return res.status(400).json({error:'Invalid sticker.'});saveMessage(req,res,c,'',null,url)});

app.get('/api/notifications',auth,(req,res)=>res.json(db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50').all(req.user.id)));
app.post('/api/notifications/read',auth,(req,res)=>{db.prepare('UPDATE notifications SET read=1 WHERE user_id=?').run(req.user.id);res.status(204).end()});

app.get('/api/posts',auth,(req,res)=>res.json(db.prepare(`SELECT p.id,p.body,p.created_at,u.id user_id,u.username,u.avatar,(SELECT COUNT(*) FROM post_likes l WHERE l.post_id=p.id) likes,(SELECT COUNT(*) FROM comments c WHERE c.post_id=p.id) comments,(SELECT COUNT(*) FROM post_likes l2 WHERE l2.post_id=p.id AND l2.user_id=?) liked FROM posts p JOIN users u ON u.id=p.user_id WHERE NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=? AND b.blocked_id=p.user_id) OR (b.blocker_id=p.user_id AND b.blocked_id=?)) ORDER BY p.id DESC LIMIT 100`).all(req.user.id,req.user.id,req.user.id)));
app.post('/api/posts',auth,(req,res)=>{const body=String(req.body.body||'').trim().slice(0,5000);if(!body)return res.status(400).json({error:'Post cannot be empty.'});const x=db.prepare('INSERT INTO posts(user_id,body) VALUES(?,?)').run(req.user.id,body);addXP(req.user.id,15,'Published a post');awardBadge(req.user.id,'first-post');res.status(201).json(db.prepare(`SELECT p.id,p.body,p.created_at,u.id user_id,u.username,u.avatar,0 likes,0 comments,0 liked FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=?`).get(x.lastInsertRowid))});
app.post('/api/posts/:id/like',auth,(req,res)=>{const p=db.prepare('SELECT user_id FROM posts WHERE id=?').get(req.params.id);if(!p||isBlocked(req.user.id,p.user_id))return res.status(404).json({error:'Post unavailable'});const exists=db.prepare('SELECT 1 FROM post_likes WHERE post_id=? AND user_id=?').get(req.params.id,req.user.id);if(exists)db.prepare('DELETE FROM post_likes WHERE post_id=? AND user_id=?').run(req.params.id,req.user.id);else{db.prepare('INSERT INTO post_likes(post_id,user_id) VALUES(?,?)').run(req.params.id,req.user.id);if(p.user_id!==req.user.id)notify(p.user_id,'like',`${publicUser(req.user.id).username} liked your post.`)}res.json({liked:!exists})});
app.post('/api/posts/:id/comments',auth,(req,res)=>{const body=String(req.body.body||'').trim().slice(0,1000);const p=db.prepare('SELECT user_id FROM posts WHERE id=?').get(req.params.id);if(!p||!body||isBlocked(req.user.id,p.user_id))return res.status(400).json({error:'Unable to comment.'});const x=db.prepare('INSERT INTO comments(post_id,user_id,body) VALUES(?,?,?)').run(req.params.id,req.user.id,body);if(p.user_id!==req.user.id)notify(p.user_id,'comment',`${publicUser(req.user.id).username} commented on your post.`);res.status(201).json({id:x.lastInsertRowid,body,username:publicUser(req.user.id).username})});

app.post('/api/users/:id/block',auth,(req,res)=>{const id=Number(req.params.id);if(id===req.user.id||!publicUser(id))return res.status(400).json({error:'Invalid user'});db.prepare('INSERT OR IGNORE INTO blocks(blocker_id,blocked_id) VALUES(?,?)').run(req.user.id,id);res.status(204).end()});
app.post('/api/reports',auth,(req,res)=>{const reported_user_id=req.body.reported_user_id?Number(req.body.reported_user_id):null,reported_post_id=req.body.reported_post_id?Number(req.body.reported_post_id):null,reason=String(req.body.reason||'').trim().slice(0,500);if(!reason||(reported_user_id&&!publicUser(reported_user_id)))return res.status(400).json({error:'Report details are invalid.'});db.prepare('INSERT INTO reports(reporter_id,reported_user_id,reported_post_id,reason) VALUES(?,?,?,?)').run(req.user.id,reported_user_id,reported_post_id,reason);res.status(201).json({ok:true})});

app.get('/api/search',auth,(req,res)=>{const q=String(req.query.q||'').trim().slice(0,80);if(!q)return res.json({users:[],projects:[],posts:[]});const like=`%${q}%`;res.json({users:db.prepare('SELECT id,username,bio,avatar FROM users WHERE username LIKE ? AND id<>? LIMIT 20').all(like,req.user.id),projects:db.prepare(`SELECT p.id,p.title,p.tag,p.description,u.username owner FROM projects p JOIN users u ON u.id=p.user_id WHERE (p.title LIKE ? OR p.tag LIKE ? OR p.description LIKE ?) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=? AND b.blocked_id=p.user_id) OR (b.blocker_id=p.user_id AND b.blocked_id=?)) LIMIT 20`).all(like,like,like,req.user.id,req.user.id),posts:db.prepare(`SELECT p.id,p.body,u.username FROM posts p JOIN users u ON u.id=p.user_id WHERE p.body LIKE ? AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=? AND b.blocked_id=p.user_id) OR (b.blocker_id=p.user_id AND b.blocked_id=?)) LIMIT 20`).all(like,req.user.id,req.user.id)});
});


function addXP(userId,amount,reason){db.prepare('INSERT INTO xp_events(user_id,amount,reason) VALUES(?,?,?)').run(userId,amount,reason);}
function xpTotal(userId){return db.prepare('SELECT COALESCE(SUM(amount),0) xp FROM xp_events WHERE user_id=?').get(userId).xp}
function levelFor(xp){return Math.floor(Number(xp)/250)+1}
function awardBadge(userId,code){const b=db.prepare('SELECT id FROM badges WHERE code=?').get(code);if(b)db.prepare('INSERT OR IGNORE INTO user_badges(user_id,badge_id) VALUES(?,?)').run(userId,b.id)}
app.get('/api/dashboard',auth,(req,res)=>{const xp=xpTotal(req.user.id);const level=levelFor(xp);const next=level*250;const skills=db.prepare('SELECT * FROM skills WHERE user_id=?').all(req.user.id);const projects=db.prepare('SELECT COUNT(*) c FROM projects WHERE user_id=?').get(req.user.id).c;const followers=db.prepare('SELECT COUNT(*) c FROM follows WHERE following_id=?').get(req.user.id).c;const following=db.prepare('SELECT COUNT(*) c FROM follows WHERE follower_id=?').get(req.user.id).c;const badges=db.prepare(`SELECT b.* FROM badges b JOIN user_badges ub ON ub.badge_id=b.id WHERE ub.user_id=? ORDER BY ub.earned_at DESC`).all(req.user.id);res.json({xp,level,next,skills,projects,followers,following,badges});});
app.get('/api/feed',auth,(req,res)=>{const rows=db.prepare(`SELECT p.id,p.body,p.created_at,u.id user_id,u.username,u.avatar,(SELECT COUNT(*) FROM post_likes WHERE post_id=p.id) likes,(SELECT COUNT(*) FROM comments WHERE post_id=p.id) comments,(SELECT COUNT(*) FROM post_likes WHERE post_id=p.id AND user_id=?) liked,(SELECT COUNT(*) FROM saved_posts WHERE post_id=p.id AND user_id=?) saved FROM posts p JOIN users u ON u.id=p.user_id WHERE (p.user_id=? OR EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=? AND f.following_id=p.user_id) OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id=?)) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=? AND b.blocked_id=p.user_id) OR (b.blocker_id=p.user_id AND b.blocked_id=?)) ORDER BY p.id DESC LIMIT 100`).all(req.user.id,req.user.id,req.user.id,req.user.id,req.user.id,req.user.id,req.user.id);res.json(rows.length?rows:db.prepare(`SELECT p.id,p.body,p.created_at,u.id user_id,u.username,u.avatar,(SELECT COUNT(*) FROM post_likes WHERE post_id=p.id) likes,(SELECT COUNT(*) FROM comments WHERE post_id=p.id) comments,0 liked,0 saved FROM posts p JOIN users u ON u.id=p.user_id WHERE NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker_id=? AND b.blocked_id=p.user_id) OR (b.blocker_id=p.user_id AND b.blocked_id=?)) ORDER BY p.id DESC LIMIT 100`).all(req.user.id,req.user.id));});
app.post('/api/users/:id/follow',auth,(req,res)=>{const id=Number(req.params.id);if(id===req.user.id||!publicUser(id)||isBlocked(req.user.id,id))return res.status(400).json({error:'Invalid account'});const ex=db.prepare('SELECT 1 FROM follows WHERE follower_id=? AND following_id=?').get(req.user.id,id);if(ex)db.prepare('DELETE FROM follows WHERE follower_id=? AND following_id=?').run(req.user.id,id);else{db.prepare('INSERT INTO follows(follower_id,following_id) VALUES(?,?)').run(req.user.id,id);notify(id,'follow',`${publicUser(req.user.id).username} followed you.`);addXP(req.user.id,10,'Followed a creator');}res.json({following:!ex});});
app.post('/api/posts/:id/save',auth,(req,res)=>{const ex=db.prepare('SELECT 1 FROM saved_posts WHERE user_id=? AND post_id=?').get(req.user.id,req.params.id);if(ex)db.prepare('DELETE FROM saved_posts WHERE user_id=? AND post_id=?').run(req.user.id,req.params.id);else db.prepare('INSERT OR IGNORE INTO saved_posts(user_id,post_id) VALUES(?,?)').run(req.user.id,req.params.id);res.json({saved:!ex});});
app.get('/api/challenges',auth,(req,res)=>res.json(db.prepare(`SELECT c.*,COALESCE(cp.completed,0) completed FROM challenges c LEFT JOIN challenge_progress cp ON cp.challenge_id=c.id AND cp.user_id=? ORDER BY c.id`).all(req.user.id)));
app.post('/api/challenges/:id/complete',auth,(req,res)=>{const c=db.prepare('SELECT * FROM challenges WHERE id=?').get(req.params.id);if(!c)return res.status(404).json({error:'Challenge not found'});const ex=db.prepare('SELECT completed FROM challenge_progress WHERE user_id=? AND challenge_id=?').get(req.user.id,c.id);if(ex?.completed)return res.json({completed:true,xp:xpTotal(req.user.id)});db.prepare('INSERT INTO challenge_progress(user_id,challenge_id,completed) VALUES(?,?,1) ON CONFLICT(user_id,challenge_id) DO UPDATE SET completed=1').run(req.user.id,c.id);addXP(req.user.id,c.xp,'Completed: '+c.title);awardBadge(req.user.id,'challenge-complete');res.json({completed:true,xp:xpTotal(req.user.id)});});
app.get('/api/skill-map',auth,(req,res)=>{const nodes=db.prepare('SELECT * FROM skill_nodes ORDER BY category,id').all();res.json(nodes);});
app.post('/api/learning-rooms',auth,(req,res)=>{const name=String(req.body.name||'').trim().slice(0,100),skill=String(req.body.skill||'').trim().slice(0,60),description=String(req.body.description||'').trim().slice(0,500);if(!name||!skill||!description)return res.status(400).json({error:'Complete the room details.'});const x=db.prepare('INSERT INTO learning_rooms(name,skill,description,created_by) VALUES(?,?,?,?)').run(name,skill,description,req.user.id);db.prepare('INSERT INTO room_members(room_id,user_id) VALUES(?,?)').run(x.lastInsertRowid,req.user.id);res.status(201).json({id:x.lastInsertRowid,name,skill,description});});
app.get('/api/learning-rooms',auth,(req,res)=>res.json(db.prepare(`SELECT r.*,u.username host,(SELECT COUNT(*) FROM room_members rm WHERE rm.room_id=r.id) members,EXISTS(SELECT 1 FROM room_members rm2 WHERE rm2.room_id=r.id AND rm2.user_id=?) joined FROM learning_rooms r JOIN users u ON u.id=r.created_by ORDER BY r.id DESC`).all(req.user.id)));
app.post('/api/learning-rooms/:id/join',auth,(req,res)=>{const r=db.prepare('SELECT * FROM learning_rooms WHERE id=?').get(req.params.id);if(!r)return res.status(404).json({error:'Room not found'});db.prepare('INSERT OR IGNORE INTO room_members(room_id,user_id) VALUES(?,?)').run(r.id,req.user.id);addXP(req.user.id,15,'Joined a learning room');res.status(204).end();});
app.get('/api/events',auth,(req,res)=>res.json(db.prepare(`SELECT e.*,u.username host,(SELECT COUNT(*) FROM event_members em WHERE em.event_id=e.id) attendees,EXISTS(SELECT 1 FROM event_members em2 WHERE em2.event_id=e.id AND em2.user_id=?) joined FROM events e JOIN users u ON u.id=e.host_id ORDER BY e.starts_at ASC`).all(req.user.id)));
app.post('/api/events',auth,(req,res)=>{const title=String(req.body.title||'').trim().slice(0,120),description=String(req.body.description||'').trim().slice(0,500),starts_at=String(req.body.starts_at||'').trim();if(!title||!description||!starts_at)return res.status(400).json({error:'Complete event details.'});const x=db.prepare('INSERT INTO events(title,description,starts_at,host_id) VALUES(?,?,?,?)').run(title,description,starts_at,req.user.id);db.prepare('INSERT INTO event_members(event_id,user_id) VALUES(?,?)').run(x.lastInsertRowid,req.user.id);res.status(201).json({id:x.lastInsertRowid,title,description,starts_at,host:publicUser(req.user.id).username});});
app.post('/api/events/:id/join',auth,(req,res)=>{db.prepare('INSERT OR IGNORE INTO event_members(event_id,user_id) VALUES(?,?)').run(req.params.id,req.user.id);addXP(req.user.id,10,'Joined an event');res.status(204).end();});
app.get('/api/vault',auth,(req,res)=>res.json(db.prepare('SELECT * FROM vault_items WHERE user_id=? ORDER BY id DESC').all(req.user.id)));
app.post('/api/vault',auth,(req,res)=>{const title=String(req.body.title||'').trim().slice(0,120),type=String(req.body.type||'note').trim().slice(0,30),content=String(req.body.content||'').trim().slice(0,10000);if(!title||!content)return res.status(400).json({error:'Title and content are required.'});const x=db.prepare('INSERT INTO vault_items(user_id,title,type,content) VALUES(?,?,?,?)').run(req.user.id,title,type,content);res.status(201).json(db.prepare('SELECT * FROM vault_items WHERE id=?').get(x.lastInsertRowid));});
app.delete('/api/vault/:id',auth,(req,res)=>{db.prepare('DELETE FROM vault_items WHERE id=? AND user_id=?').run(req.params.id,req.user.id);res.status(204).end();});
app.get('/api/resources',auth,(req,res)=>res.json(db.prepare('SELECT r.*,u.username creator FROM resources r JOIN users u ON u.id=r.created_by ORDER BY r.id DESC').all()));
app.post('/api/resources',auth,(req,res)=>{const title=String(req.body.title||'').trim().slice(0,120),category=String(req.body.category||'').trim().slice(0,50),url=String(req.body.url||'').trim().slice(0,500),description=String(req.body.description||'').trim().slice(0,500);if(!title||!category||!url||!description)return res.status(400).json({error:'Complete resource details.'});const x=db.prepare('INSERT INTO resources(title,category,url,description,created_by) VALUES(?,?,?,?,?)').run(title,category,url,description,req.user.id);res.status(201).json({id:x.lastInsertRowid,title,category,url,description});});
app.get('/api/competitions',auth,(req,res)=>res.json(db.prepare(`SELECT c.*,u.username host,EXISTS(SELECT 1 FROM competition_members cm WHERE cm.competition_id=c.id AND cm.user_id=?) joined FROM competitions c JOIN users u ON u.id=c.created_by ORDER BY c.starts_at`).all(req.user.id)));
app.post('/api/competitions/:id/join',auth,(req,res)=>{db.prepare('INSERT OR IGNORE INTO competition_members(competition_id,user_id) VALUES(?,?)').run(req.params.id,req.user.id);addXP(req.user.id,20,'Joined a competition');res.status(204).end();});
app.post('/api/competitions',auth,(req,res)=>{const {title,category,description,starts_at,ends_at}=Object.fromEntries(['title','category','description','starts_at','ends_at'].map(k=>[k,String(req.body[k]||'').trim()]));if(!title||!category||!description||!starts_at||!ends_at)return res.status(400).json({error:'Complete competition details.'});const x=db.prepare('INSERT INTO competitions(title,category,description,starts_at,ends_at,created_by) VALUES(?,?,?,?,?,?)').run(title,category,description,starts_at,ends_at,req.user.id);res.status(201).json({id:x.lastInsertRowid,title,category,description,starts_at,ends_at});});
app.get('/api/project/:id/tasks',auth,(req,res)=>res.json(db.prepare('SELECT * FROM project_tasks WHERE project_id=?').all(req.params.id)));
app.post('/api/project/:id/tasks',auth,(req,res)=>{const p=db.prepare('SELECT * FROM projects WHERE id=?').get(req.params.id);if(!p)return res.status(404).json({error:'Project not found'});const title=String(req.body.title||'').trim().slice(0,200);if(!title)return res.status(400).json({error:'Task title required'});const x=db.prepare('INSERT INTO project_tasks(project_id,title) VALUES(?,?)').run(p.id,title);res.status(201).json({id:x.lastInsertRowid,title,done:0});});
app.patch('/api/project-tasks/:id',auth,(req,res)=>{const t=db.prepare('SELECT pt.*,p.user_id FROM project_tasks pt JOIN projects p ON p.id=pt.project_id WHERE pt.id=?').get(req.params.id);if(!t||t.user_id!==req.user.id)return res.status(404).json({error:'Task not found'});db.prepare('UPDATE project_tasks SET done=? WHERE id=?').run(req.body.done?1:0,t.id);res.status(204).end();});
app.get('/api/saved-posts',auth,(req,res)=>res.json(db.prepare(`SELECT p.id,p.body,p.created_at,u.username,u.avatar FROM saved_posts s JOIN posts p ON p.id=s.post_id JOIN users u ON u.id=p.user_id WHERE s.user_id=? ORDER BY s.post_id DESC`).all(req.user.id)));


app.get('/api/mentor-requests',auth,(req,res)=>res.json(db.prepare(`SELECT mr.*,u.username FROM mentor_requests mr JOIN users u ON u.id=mr.user_id WHERE mr.status='open' ORDER BY mr.id DESC LIMIT 50`).all()));
app.post('/api/mentor-requests',auth,(req,res)=>{const skill=String(req.body.skill||'').trim().slice(0,80),goal=String(req.body.goal||'').trim().slice(0,500);if(!skill||!goal)return res.status(400).json({error:'Skill and goal are required.'});const x=db.prepare('INSERT INTO mentor_requests(user_id,skill,goal) VALUES(?,?,?)').run(req.user.id,skill,goal);res.status(201).json({id:x.lastInsertRowid,skill,goal,status:'open',username:publicUser(req.user.id).username});});
app.post('/api/mentor-requests/:id/interest',auth,(req,res)=>{const r=db.prepare("SELECT * FROM mentor_requests WHERE id=? AND status='open'").get(req.params.id);if(!r||r.user_id===req.user.id)return res.status(400).json({error:'You cannot respond to your own request.'});db.prepare('INSERT OR IGNORE INTO mentor_interests(request_id,user_id) VALUES(?,?)').run(r.id,req.user.id);notify(r.user_id,'mentor',`${publicUser(req.user.id).username} offered structured help for your ${r.skill} goal.`);res.status(204).end();});

// WebRTC signaling for group Live rooms. Media stays peer-to-peer; the server only relays signaling messages.
const liveWSS=new WebSocketServer({noServer:true});
const liveRooms=new Map(); // conversationId -> Map(userId -> socket)

function liveUserFromToken(token){
  try{return jwt.verify(token,JWT_SECRET)}catch{return null}
}
function sendWS(ws,payload){if(ws.readyState===1)ws.send(JSON.stringify(payload))}
function roomMembers(conversationId){return liveRooms.get(String(conversationId))||new Map()}

liveWSS.on('connection',(ws,req,{userId,conversationId})=>{
  const key=String(conversationId);
  let room=liveRooms.get(key);
  if(!room){room=new Map();liveRooms.set(key,room)}
  if(room.has(userId)){
    sendWS(ws,{type:'error',message:'You are already connected to this Live room.'});
    ws.close(1008,'Already connected');
    return;
  }
  room.set(userId,ws);
  const meUser=publicUser(userId);
  const peers=[...room.entries()].filter(([id])=>id!==userId).map(([id])=>({id,username:publicUser(id)?.username||'Teen'}));
  sendWS(ws,{type:'peers',peers});
  for(const [id,peer] of room){
    if(id!==userId)sendWS(peer,{type:'peer-joined',peer:{id:userId,username:meUser?.username||'Teen'}});
  }
  const leave=()=>{
    if(!room.has(userId))return;
    room.delete(userId);
    for(const [,peer] of room)sendWS(peer,{type:'peer-left',peerId:userId});
    if(room.size===0)liveRooms.delete(key);
  };
  ws.on('message',raw=>{
    let msg;try{msg=JSON.parse(raw.toString())}catch{return}
    if(!msg||typeof msg.type!=='string')return;
    const target=Number(msg.to);
    if(!target||target===userId||!room.has(target))return;
    const allowed=['offer','answer','ice'];
    if(!allowed.includes(msg.type))return;
    sendWS(room.get(target),{type:msg.type,from:userId,username:meUser?.username||'Teen',data:msg.data});
  });
  ws.on('close',leave);ws.on('error',leave);
});

httpServer.on('upgrade',(req,socket,head)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname!=='/live')return socket.destroy();
    const token=url.searchParams.get('token');
    const conversationId=Number(url.searchParams.get('conversationId'));
    const decoded=liveUserFromToken(token||'');
    if(!decoded||!conversationId)return socket.destroy();
    const c=db.prepare(`SELECT c.id,c.type FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id WHERE c.id=? AND cm.user_id=?`).get(conversationId,decoded.id);
    if(!c||c.type!=='group')return socket.destroy();
    liveWSS.handleUpgrade(req,socket,head,ws=>liveWSS.emit('connection',ws,req,{userId:Number(decoded.id),conversationId}));
  }catch{socket.destroy()}
});

app.use((req,res,next)=>{ if(req.method==='GET' && !req.path.startsWith('/api/')) return res.sendFile(path.join(__dirname,'public','index.html')); next(); });
httpServer.listen(PORT,()=>console.log(`Teens Gate running on http://localhost:${PORT}`));
