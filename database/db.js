const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'brekouthub.db');

let db = null;
let SQL = null;

// sql.js returns column data as arrays; we need to convert to objects
function rowsToObjects(result) {
  if (!result || result.length === 0) return [];
  const columns = result[0].columns;
  const values = result[0].values;
  return values.map(row => {
    const obj = {};
    columns.forEach((col, i) => { obj[col] = row[i]; });
    return obj;
  });
}

// Synchronous wrapper around sql.js for get/all/run
class DbWrapper {
  constructor(sqlDb) {
    this._db = sqlDb;
  }

  exec(sql) {
    this._db.run(sql);
  }

  prepare(sql) {
    const self = this;
    return {
      sql,
      run(...params) {
        const normalizedParams = params.flat();
        self._db.run(sql, normalizedParams);
        const row = rowsToObjects(self._db.exec('SELECT last_insert_rowid() as id'));
        return { lastInsertRowid: row[0] ? row[0].id : null };
      },
      get(...params) {
        const normalizedParams = params.flat();
        const stmt = self._db.prepare(sql);
        stmt.bind(normalizedParams);
        if (stmt.step()) {
          const cols = stmt.getColumnNames();
          const vals = stmt.get();
          const obj = {};
          cols.forEach((c, i) => { obj[c] = vals[i] !== undefined ? vals[i] : null; });
          stmt.free();
          return obj;
        }
        stmt.free();
        return undefined;
      },
      all(...params) {
        const normalizedParams = params.flat();
        const stmt = self._db.prepare(sql);
        stmt.bind(normalizedParams);
        const results = [];
        while (stmt.step()) {
          const cols = stmt.getColumnNames();
          const vals = stmt.get();
          const obj = {};
          cols.forEach((c, i) => { obj[c] = vals[i] !== undefined ? vals[i] : null; });
          results.push(obj);
        }
        stmt.free();
        return results;
      }
    };
  }
}

function saveDb() {
  if (db && SQL) {
    const data = db._db.export();
    fs.writeFileSync(DB_PATH, Buffer.from(data));
  }
}

async function initSql() {
  if (!SQL) {
    SQL = await require('sql.js')({
      locateFile: file => path.join(__dirname, '../node_modules/sql.js/dist/', file)
    });
  }
  return SQL;
}

function getDb() {
  if (!db) throw new Error('Database not initialized. Call initDb() first.');
  return db;
}

async function initDb() {
  const SqlJs = await initSql();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    const sqlDb = new SqlJs.Database(fileBuffer);
    db = new DbWrapper(sqlDb);
  } else {
    const sqlDb = new SqlJs.Database();
    db = new DbWrapper(sqlDb);
  }

  db._db.run('PRAGMA foreign_keys = ON;');

  db._db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'player',
    sport TEXT,
    grade_level TEXT,
    gender TEXT,
    height TEXT,
    weight INTEGER,
    gpa REAL,
    bio TEXT,
    avatar_url TEXT,
    school TEXT,
    verified INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db._db.run(`CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    media_url TEXT,
    media_type TEXT,
    sport_tag TEXT,
    hashtags TEXT,
    views INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db._db.run(`CREATE TABLE IF NOT EXISTS interactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    content TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db._db.run(`CREATE TABLE IF NOT EXISTS follows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    follower_id INTEGER NOT NULL,
    following_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(follower_id, following_id)
  )`);

  db._db.run(`CREATE TABLE IF NOT EXISTS businesses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT,
    address TEXT,
    city TEXT,
    state TEXT,
    lat REAL,
    lng REAL,
    phone TEXT,
    website TEXT,
    verified INTEGER DEFAULT 0,
    featured INTEGER DEFAULT 0,
    stripe_status TEXT DEFAULT 'inactive',
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db._db.run(`CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    business_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    rating INTEGER NOT NULL,
    body TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db._db.run(`CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    receiver_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    read INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db._db.run(`CREATE TABLE IF NOT EXISTS recruiter_watchlist (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recruiter_id INTEGER NOT NULL,
    athlete_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(recruiter_id, athlete_id)
  )`);

  db._db.run(`CREATE TABLE IF NOT EXISTS recruiter_updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recruiter_id INTEGER NOT NULL,
    sport TEXT,
    content TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  )`);

  db._db.run(`CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    message TEXT NOT NULL,
    read INTEGER DEFAULT 0,
    from_user_id INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  )`)
  // Seed check
  const userCount = db.prepare("SELECT COUNT(*) as count FROM users").get();
  if (userCount && userCount.count > 0) { console.log("Database already seeded"); return; }
  console.log("Seeding database...");
  const hash = bcrypt.hashSync("demo123", 10);
  const iu = (email,fn,ln,role,sport,grade,gender,height,weight,gpa,bio,avatar,school,v) => {
    db._db.run("INSERT INTO users (email,password_hash,first_name,last_name,role,sport,grade_level,gender,height,weight,gpa,bio,avatar_url,school,verified) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",[email,hash,fn,ln,role,sport,grade,gender,height,weight,gpa,bio,avatar,school,v?1:0]);
    return rowsToObjects(db._db.exec("SELECT last_insert_rowid() as id"))[0].id;
  };
  const u0=iu("demo@brekouthub.com","Marcus","Johnson","player","Basketball","11th Grade","Male","6ft4",195,3.8,"Point guard with 1200+ career points. Targeting D1 programs.","https://i.pravatar.cc/150?img=33","Lincoln High School",true);
  const u1=iu("sarah.chen@email.com","Sarah","Chen","player","Soccer","10th Grade","Female","5ft7",135,3.9,"Central midfielder and varsity captain. 3x All-State.","https://i.pravatar.cc/150?img=47","Westview High School",true);
  const u2=iu("deandre.williams@email.com","DeAndre","Williams","player","Football","12th Grade","Male","6ft2",215,3.5,"Wide receiver with 4.4s 40-yard dash. Route technician.","https://i.pravatar.cc/150?img=52","Jefferson High School",true);
  const u3=iu("aaliyah.brooks@email.com","Aaliyah","Brooks","player","Track & Field","11th Grade","Female","5ft6",128,4,"State champion 400m, 3 years running. Eyes on 2028 Olympics.","https://i.pravatar.cc/150?img=44","Riverside Academy",true);
  const u4=iu("tyler.rodriguez@email.com","Tyler","Rodriguez","player","Baseball","10th Grade","Male","6ft0",180,3.7,"Pitcher with 87mph fastball. Two-sport athlete.","https://i.pravatar.cc/150?img=59","Central High School",false);
  const u5=iu("emma.thompson@email.com","Emma","Thompson","player","Volleyball","12th Grade","Female","6ft1",160,3.8,"Outside hitter with 450+ kills. Five D1 programs interested.","https://i.pravatar.cc/150?img=48","Northside Academy",true);
  const u6=iu("jalen.harris@email.com","Jalen","Harris","player","Basketball","12th Grade","Male","6ft6",210,3.6,"Power forward. 18 PPG, 11 RPG. Rim protector who can hit the three.","https://i.pravatar.cc/150?img=53","Eastside High School",true);
  const u7=iu("priya.patel@email.com","Priya","Patel","player","Soccer","11th Grade","Female","5ft5",130,4,"Goalkeeper. 78% save rate. Two-time regional champion.","https://i.pravatar.cc/150?img=45","Lakeside High School",false);
  const u8=iu("carlos.rivera@email.com","Carlos","Rivera","player","Football","11th Grade","Male","5ft11",185,3.4,"Running back. 1400 rushing yards. Explosive first step.","https://i.pravatar.cc/150?img=57","South Ridge High",false);
  const u9=iu("maya.jackson@email.com","Maya","Jackson","player","Track & Field","12th Grade","Female","5ft8",140,3.9,"Long jumper and sprinter. School record holder in 100m.","https://i.pravatar.cc/150?img=46","Metro Academy",true);
  const u10=iu("noah.kim@email.com","Noah","Kim","player","Baseball","11th Grade","Male","5ft10",175,3.5,"Shortstop with .385 average. State tournament veteran.","https://i.pravatar.cc/150?img=60","Valley High School",false);
  const u11=iu("zoe.martinez@email.com","Zoe","Martinez","player","Volleyball","11th Grade","Female","5ft9",150,3.7,"Libero. 94% passing efficiency. Defense is an art form.","https://i.pravatar.cc/150?img=49","Crestwood Academy",false);
  const u12=iu("diane.johnson@email.com","Diane","Johnson","parent",null,null,"Female",null,null,null,"Proud mom of Marcus Johnson. Following his journey every step.","https://i.pravatar.cc/150?img=25",null,false);
  const u13=iu("robert.chen@email.com","Robert","Chen","parent",null,null,"Male",null,null,null,"Sarah Chen dad. Former college soccer player.","https://i.pravatar.cc/150?img=30",null,false);
  const u14=iu("recruiter@brekouthub.com","Mike","Davis","recruiter","Basketball",null,"Male",null,null,null,"Head Scout at University of Texas. Looking for elite guards.","https://i.pravatar.cc/150?img=36","University of Texas",true);
  const u15=iu("lisa.park@email.com","Lisa","Park","recruiter","Soccer",null,"Female",null,null,null,"Soccer Recruiting Coordinator at Michigan State. 3 scholarships for Fall 2026.","https://i.pravatar.cc/150?img=27","Michigan State University",true);
  const u16=iu("coach.wilson@email.com","James","Wilson","recruiter","Football",null,"Male",null,null,null,"Assistant Recruiting Coach at Ohio State Football.","https://i.pravatar.cc/150?img=38","Ohio State University",true);
  const u17=iu("scout.thomas@email.com","Amanda","Thomas","recruiter","Track & Field",null,"Female",null,null,null,"Track and Field Coordinator at UCLA. Seeking top sprinters.","https://i.pravatar.cc/150?img=28","UCLA",true);
  const u18=iu("business@brekouthub.com","Elite","Highlights","business",null,null,null,null,null,null,"Premier sports videography. 200+ athletes earned college offers.","https://i.pravatar.cc/150?img=10",null,true);
  const u19=iu("prosports@email.com","Pro","Sports","business",null,null,null,null,null,null,"Professional sports photography. ESPN-quality imagery.","https://i.pravatar.cc/150?img=11",null,true);
  const ib = (uid,name,cat,desc,addr,city,state,phone,web,v,f) => {
    db._db.run("INSERT INTO businesses (user_id,name,category,description,address,city,state,phone,website,verified,featured,stripe_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",[uid,name,cat,desc,addr,city,state,phone,web,v?1:0,f?1:0,"active"]);
    return rowsToObjects(db._db.exec("SELECT last_insert_rowid() as id"))[0].id;
  };
  const b0=ib(u18,"Elite Highlight Films","Videographer","Premium sports highlight reels. Over 200 athletes signed to college programs after using our services.","123 Sports Blvd","Chicago","IL","(312) 555-0192","www.elitehighlightfilms.com",true,true);
  const b1=ib(u19,"Pro Sports Photography","Photographer","Action photography that captures your athletic peak. Our photographers have shot for ESPN and Sports Illustrated.","456 Lens Ave","Chicago","IL","(312) 555-0287","www.prosportsphotography.com",true,false);
  const b2=ib(null,"NIL Advisors LLC","NIL/Legal","Navigate the NIL landscape. Our attorneys specialize in student-athlete rights. Free 30-minute consultation.","789 Legal Plaza","Austin","TX","(512) 555-0341","www.niladvisors.com",true,false);
  const b3=ib(null,"Champion Training Academy","Trainer","Elite athletic training. Sport-specific strength, speed, agility. Former D1 coaches. Free assessment.","321 Champion Way","Dallas","TX","(214) 555-0419","www.championtraining.com",true,true);
  const b4=ib(null,"Athletic Tax Solutions","CPA","Tax professionals who understand athletes. NIL income, scholarship implications. Free initial consultation.","555 Finance St","New York","NY","(212) 555-0523","www.athletictax.com",true,false);
  const b5=ib(null,"Sports Nutrition Plus","Nutrition","Science-backed nutrition plans for athletic performance. Custom meal plans and recovery protocols.","888 Nutrition Blvd","Los Angeles","CA","(310) 555-0618","www.sportsnutritionplus.com",false,false);
  const b6=ib(null,"Next Level Speed Training","Trainer","Specialized speed and agility training. ForcePlate protocol helped 50+ athletes cut 0.2s off their 40.","101 Velocity Dr","Atlanta","GA","(404) 555-0722","www.nextlevelspeed.com",true,true);
  const b7=ib(null,"Athletes Media Group","Videographer","Full-service digital brand building. Highlight reels, social content, live streaming, personal brand strategy.","200 Brand Blvd","Miami","FL","(305) 555-0833","www.athletesmediagroup.com",false,false);
  const b8=ib(null,"Sports Law Partners","NIL/Legal","Full-service sports law. NIL contracts, scholarship agreements, transfer portal guidance.","300 Justice Ave","Los Angeles","CA","(310) 555-0944","www.sportslawpartners.com",true,false);
  const b9=ib(null,"Peak Performance Nutrition","Nutrition","Competition-day fueling and year-round nutrition periodization. Virtual and in-person consultations.","400 Fuel St","Denver","CO","(720) 555-1055","www.peakperformancenutrition.com",true,false);
  const b10=ib(null,"SportsShot Photography","Photographer","Affordable action sports photography. Event coverage, portrait sessions, and recruiting packages.","500 Shutter Lane","Phoenix","AZ","(602) 555-1166","www.sportsshotphoto.com",false,false);
  const b11=ib(null,"Athlete Wealth Advisors","CPA","Financial planning for current and future pro athletes. NIL income management and scholarship tax guidance.","600 Wealth Way","Charlotte","NC","(704) 555-1277","www.athletewealthadvisors.com",true,false);
  const rv=(bid,uid,rat,body,days)=>{const dt=new Date();dt.setDate(dt.getDate()-days);db._db.run("INSERT INTO reviews (business_id,user_id,rating,body,created_at) VALUES (?,?,?,?,?)",[bid,uid,rat,body,dt.toISOString().replace("T"," ").slice(0,19)]);};
  rv(b0,u0,5,"Marcus here - they made my highlight tape look like an ESPN feature. Already got 3 college coaches reaching out!",5);
  rv(b0,u1,5,"Sarah - slow-mo corner kick got 12K views overnight. Absolute game changer for recruiting.",12);
  rv(b0,u2,5,"DeAndre - these guys know how to make receivers look explosive. Route tree breakdown was perfection.",20);
  rv(b0,u3,4,"Amazing work on my 400m footage. Two D1 programs reached out within a week.",8);
  rv(b0,u6,5,"Best recruiting video investment I ever made. Every basketball player targeting D1 needs this.",15);
  rv(b1,u0,5,"Action shots are unreal, magazine quality. Got 200+ new followers after posting. Elite photographers.",7);
  rv(b1,u1,5,"My soccer photos look Sports Illustrated quality. Coach used one for team promo material!",14);
  rv(b1,u2,4,"Great photographers, very professional. Faster turnaround would be nice but quality is amazing.",21);
  rv(b1,u5,5,"Volleyball action shots captured my approach technique perfectly. Colleges noticed the quality.",9);
  rv(b2,u0,5,"Helped navigate my first NIL deal. Saved me from signing something that would violate NCAA rules.",10);
  rv(b2,u3,4,"Very knowledgeable NIL attorneys. Response time could be faster but they know the law.",18);
  rv(b2,u6,5,"These lawyers saved my eligibility by catching a hidden NCAA issue in a brand deal.",6);
  rv(b3,u0,5,"My 40-time dropped from 4.7 to 4.51 in 8 weeks. Coach Torres is a genius. Every serious athlete needs this.",6);
  rv(b3,u2,5,"The football program is next level. Improved my route running and separation significantly.",13);
  rv(b3,u4,5,"Best baseball conditioning I have been through. Velocity jumped 3mph in one season.",19);
  rv(b3,u8,4,"Running back specific drills are elite. Vision training made a huge difference in my game.",11);
  rv(b4,u0,5,"Filed my NIL taxes perfectly. Saved 00 vs doing it myself. They understand athlete finances.",9);
  rv(b4,u6,4,"Solid NIL tax advice. Very responsive and they understand student-athlete situations.",17);
  rv(b5,u1,4,"Great nutrition plan. Lost 5 lbs of fat while gaining speed. The customized approach works.",11);
  rv(b5,u3,5,"Pre-competition nutrition timing protocol is a game changer. Hit a PR at state finals because of it.",16);
  rv(b6,u2,5,"This speed training is legit. Cut 0.15s off my 40 in 6 weeks. ForcePlate feedback is unlike anything.",4);
  rv(b6,u8,5,"Best investment for a running back. My first-3-yards acceleration improved dramatically.",7);
  rv(b6,u0,5,"Worked on first-step explosion here. Night and day difference in my defensive stance drive.",14);
  const ip=(uid,c,mu,mt,st,ht,v,h)=>{const d=new Date();d.setHours(d.getHours()-h);db._db.run("INSERT INTO posts(user_id,content,media_url,media_type,sport_tag,hashtags,views,created_at)VALUES(?,?,?,?,?,?,?,?)",[uid,c,mu,mt,st,ht,v,d.toISOString().replace("T"," ").slice(0,19)]);return rowsToObjects(db._db.exec("SELECT last_insert_rowid() as id"))[0].id;};
  const p0=ip(u0,"Just dropped 34 points, 11 assists and 6 steals tonight. The grind never stops!","https://picsum.photos/seed/bball_game1/600/400","image","Basketball","#Basketball #PointGuard #D1Bound",4127,2);
  const p1=ip(u0,"NEW HIGHLIGHT VIDEO - Full 2025-26 season reel is LIVE. D1 programs DM me.","https://www.youtube.com/embed/LXb3EKWsInQ","video","Basketball","#HighlightReel #Recruiting #Basketball",8943,6);
  const p2=ip(u0,"Film session with Coach Davis from UT today. IQ wins championships.","https://picsum.photos/seed/bball_film/600/400","image","Basketball","#FilmStudy #IQ #Basketball",2341,18);
  const p3=ip(u1,"Hat-trick in the regional finals! Three goals, two assists - team is going to State!","https://picsum.photos/seed/soccer_goal/600/400","image","Soccer","#Soccer #HatTrick #StateChamps",5612,4);
  const p4=ip(u1,"My full season highlights are up. 3x All-State, over 40 goals. Michigan State reached out!","https://www.youtube.com/embed/dQw4w9WgXcQ","video","Soccer","#SoccerHighlights #Recruiting #AllState",7234,10);
  const p5=ip(u2,"Route running clinic with OSU WR coach this weekend. Good to elite difference.","https://picsum.photos/seed/football_wr/600/400","image","Football","#Football #WideReceiver #RouteRunning",3892,8);
  const p6=ip(u2,"4.41 at the combine workout today. New PR! Two Big Ten scouts in attendance.","https://picsum.photos/seed/football_40/600/400","image","Football","#Football #40YardDash #Combine",6127,30);
  const p7=ip(u3,"State champion for the THIRD consecutive year in the 400m. 50.8 seconds. Dreaming bigger.","https://picsum.photos/seed/track_400m/600/400","image","Track & Field","#Track #400m #StateChamp #Olympics2028",9341,12);
  const p8=ip(u3,"Training highlight reel - speed sessions, strength work, competition footage.","https://www.youtube.com/embed/M7lc1UVf-VE","video","Track & Field","#TrackHighlights #Sprinting #D1Track",4823,36);
  const p9=ip(u4,"Touched 88mph on the gun today. Velocity is coming!","https://picsum.photos/seed/baseball_pitch/600/400","image","Baseball","#Baseball #Pitching #Velocity",2156,20);
  const p10=ip(u5,"Season stats: 452 kills, 94% serve receive, 38 aces. Ready for the next level!","https://picsum.photos/seed/volleyball_spike/600/400","image","Volleyball","#Volleyball #OutsideHitter #D1Recruiting",5234,14);
  const p11=ip(u5,"Full highlights from the state tournament run. Five D1 programs reached out this week!","https://www.youtube.com/embed/9bZkp7q19f0","video","Volleyball","#VolleyballHighlights #StateTourn",8112,48);
  const p12=ip(u6,"Power forward doing power forward things. 22 points, 14 boards, 4 blocks.","https://picsum.photos/seed/bball_pf/600/400","image","Basketball","#Basketball #PowerForward #RimProtector",4891,5);
  const p13=ip(u6,"Full season highlight reel - inside scoring, three-point range, shot-blocking.","https://www.youtube.com/embed/LXb3EKWsInQ","video","Basketball","#BigMan #Basketball #HighlightReel",7623,24);
  const p14=ip(u7,"Goalkeeper training with Lisa Park from MSU today. Distribution is college-ready.","https://picsum.photos/seed/soccer_gk/600/400","image","Soccer","#Goalkeeper #Soccer #MSU",3445,16);
  const p15=ip(u8,"Game stats: 187 rushing yards, 3 TDs on 24 carries. Vision is getting sharper.","https://picsum.photos/seed/football_rb/600/400","image","Football","#Football #RunningBack #RushingYards",3789,9);
  const p16=ip(u9,"New school record in the 100m - 11.42 seconds! UCLA offer feels closer every day.","https://picsum.photos/seed/track_100m/600/400","image","Track & Field","#Track #100m #SchoolRecord #UCLA",5123,7);
  const p17=ip(u10,"Went 4-for-4 with a walk-off single in regionals. Shortstop life is everything.","https://picsum.photos/seed/baseball_ss/600/400","image","Baseball","#Baseball #Shortstop #Walkoff",2678,11);
  const p18=ip(u11,"Libero spotlight - 47 digs in the tournament. Defense wins championships.","https://picsum.photos/seed/volleyball_lib/600/400","image","Volleyball","#Volleyball #Libero #Defense",3234,22);
  const p19=ip(u14,"Recruiting update: 2 scholarship spots for 2026-27 PG/SG. DM me your highlight. GPA matters!",null,null,"Basketball","#Recruiting #TexasLonghorns #Scholarship",1892,3);
  const p20=ip(u15,"Active recruiting for central midfielders for Fall 2026. MSU Women Soccer has 3 full rides.",null,null,"Soccer","#SoccerRecruiting #MSU #Scholarship",2341,7);
  const p21=ip(u16,"Ohio State Football 2026 class spots for elite WRs and CBs. 4.4 speed required.",null,null,"Football","#OhioState #FootballRecruiting #WideReceiver",3109,15);
  const p22=ip(u17,"UCLA Track: seeking sub-11.5 women and sub-10.5 men sprinters for 2026. Tag your athletes!",null,null,"Track & Field","#UCLA #TrackRecruiting #Sprinters",2756,20);
  const p23=ip(u12,"So proud of Marcus! 34 points last night and three coaches were in the stands. My heart is full!","https://picsum.photos/seed/parent_proud/600/400","image","Basketball","#ProudMom #Basketball #Marcus",891,25);
  const p24=ip(u0,"Morning workout: 500 makes before I leave the gym. No shortcuts. Level up every single day.","https://picsum.photos/seed/bball_gym/600/400","image","Basketball","#MorningWorkout #500Makes #Grind",3456,40);
  const p25=ip(u3,"Recovery day. Ice bath, stretching, nutrition prep. The difference between good and great.","https://picsum.photos/seed/track_recovery/600/400","image","Track & Field","#Recovery #Athletics #TrackLife",2789,55);
  const p26=ip(u5,"Committed to summer training camp at MSU next month! Cannot wait to compete at that level.","https://picsum.photos/seed/volleyball_camp/600/400","image","Volleyball","#Committed #MSU #SummerCamp",4231,68);

  [[p0,[u1,u2,u3,u5,u6,u7,u8,u9,u14,u15]],[p1,[u2,u3,u4,u5,u6,u12,u14,u16]],[p2,[u1,u5,u6,u14]],[p3,[u0,u2,u6,u7,u9,u15]],[p4,[u0,u5,u8,u15,u17]],[p5,[u0,u1,u6,u8,u16]],[p6,[u0,u3,u6,u16]],[p7,[u0,u1,u2,u5,u9,u17]],[p8,[u0,u6,u9,u17]],[p10,[u0,u1,u3,u6,u15]],[p11,[u1,u3,u9,u15]],[p12,[u0,u2,u3,u7,u9,u14]],[p13,[u0,u1,u2,u14]],[p15,[u0,u1,u6,u16]],[p16,[u0,u3,u5,u17]],[p19,[u0,u1,u2,u3,u4,u5,u6]],[p20,[u1,u7,u15]],[p21,[u2,u8,u16]],[p22,[u3,u9,u17]]].forEach(([pid,uids])=>uids.forEach(uid=>{try{db._db.run("INSERT INTO interactions(post_id,user_id,type)VALUES(?,?,?)",[pid,uid,"like"]);}catch(e){}}));
  const ic=(pid,uid,body,m)=>{const d=new Date();d.setMinutes(d.getMinutes()-m);db._db.run("INSERT INTO interactions(post_id,user_id,type,content,created_at)VALUES(?,?,?,?,?)",[pid,uid,"comment",body,d.toISOString().replace("T"," ").slice(0,19)]);};
  ic(p0,u6,"That stat line is CRAZY. Coaches are watching for real.",90);
  ic(p0,u14,"Marcus - send me your latest film. We have a spot for a PG.",60);
  ic(p0,u12,"So proud of you Marcus! My heart is bursting!",45);
  ic(p1,u3,"That crossover is filthy. D1 bound no question.",300);
  ic(p1,u14,"Great reel Marcus. Sending to our coaching staff today.",180);
  ic(p3,u0,"Sarah you are built different! Hat-trick in regionals is insane!",200);
  ic(p3,u15,"Sarah - Michigan State is watching. Keep playing like this.",150);
  ic(p4,u7,"You inspire me every day Sarah. Legend status.",480);
  ic(p6,u16,"DeAndre 4.41 is elite. I am going to reach out to you via DM.",1440);
  ic(p7,u0,"THREE-PEAT! Aaliyah you are a legend. 2028 Olympics is the plan.",600);
  ic(p7,u17,"Aaliyah we need to connect. UCLA track would love to have a conversation.",500);
  ic(p10,u1,"Emma those numbers are insane. 452 kills is absurd for a junior!",700);
  ic(p10,u15,"Volleyball programs will be fighting over you Emma. Incredible season.",650);
  ic(p12,u0,"Jalen you are the most complete big man I have played against. D1 easy.",250);
  ic(p12,u14,"Jalen - UT is evaluating bigs for 2026 class. Looking forward to more film.",200);
  ic(p15,u0,"Carlos that vision is elite. How are you reading the defense like that?",400);
  ic(p16,u3,"Maya sub 11.5 is BLAZING! You are going to go pro!",340);
  ic(p19,u0,"Coach Davis sent you my film already. Looking forward to connecting!",150);
  ic(p20,u1,"Coach Park! I just sent you an email with my full highlight reel!",300);
  ic(p21,u2,"Coach Wilson - sent you a DM with my film. 4.41 speed. Please check it out!",700);

  const fw=(a,b)=>{try{db._db.run("INSERT OR IGNORE INTO follows(follower_id,following_id)VALUES(?,?)",[a,b]);}catch(e){}};
  fw(u0,u14);fw(u0,u15);fw(u0,u16);fw(u0,u17);fw(u0,u6);fw(u0,u2);fw(u0,u3);
  fw(u1,u14);fw(u1,u15);fw(u1,u17);fw(u1,u7);fw(u1,u5);fw(u1,u3);
  fw(u2,u14);fw(u2,u16);fw(u2,u8);fw(u2,u0);fw(u2,u6);
  fw(u3,u15);fw(u3,u17);fw(u3,u9);fw(u3,u0);fw(u3,u1);
  fw(u4,u14);fw(u4,u16);fw(u4,u10);fw(u4,u0);
  fw(u5,u15);fw(u5,u17);fw(u5,u11);fw(u5,u1);fw(u5,u3);
  fw(u6,u14);fw(u6,u16);fw(u6,u0);fw(u6,u2);
  fw(u7,u15);fw(u7,u17);fw(u7,u1);fw(u7,u5);
  fw(u8,u16);fw(u8,u2);fw(u8,u0);
  fw(u9,u17);fw(u9,u15);fw(u9,u3);fw(u9,u1);
  fw(u10,u14);fw(u11,u15);fw(u12,u0);fw(u13,u1);
  fw(u14,u0);fw(u14,u6);fw(u14,u2);fw(u15,u1);fw(u15,u7);fw(u15,u5);
  fw(u16,u2);fw(u16,u8);fw(u17,u3);fw(u17,u9);

  const iru=(uid,sport,content,days)=>{const d=new Date();d.setDate(d.getDate()-days);db._db.run("INSERT INTO recruiter_updates(recruiter_id,sport,content,created_at)VALUES(?,?,?,?)",[uid,sport,content,d.toISOString().replace("T"," ").slice(0,19)]);};
  iru(u14,"Basketball","SCHOLARSHIP ALERT: University of Texas has 2 spots in the 2026 class for elite guards. Academic minimum 3.2 GPA. Send highlight reels via DM.",2);
  iru(u15,"Soccer","Michigan State Women Soccer: Recruiting central midfielders for Fall 2026. Official visits available March-April.",5);
  iru(u16,"Football","Ohio State Football 2026: Prioritizing wide receivers and cornerbacks. 4.4+ speed required for WR consideration.",8);
  iru(u17,"Track & Field","UCLA Track and Field: Seeking sub-11.5 women and sub-10.5 men sprinters for 2026. Scholarships available.",10);
  iru(u14,"Basketball","CAMPUS VISIT UPDATE: Open dates for unofficial visits in April. Athletes who sent film will receive invitations this week.",14);
  iru(u15,"Soccer","MSU coaches watching: Pacific Showcase (CA), Heartland Cup (IL), Southeast Invitational (GA). Tag us if competing!",18);
  iru(u16,"Football","Ohio State coaches at 12 spring games in March. Contact recruiting office for schedule. Transcripts required.",21);

  const im=(f,t,body,m)=>{const d=new Date();d.setMinutes(d.getMinutes()-m);db._db.run("INSERT INTO messages(sender_id,receiver_id,content,read,created_at)VALUES(?,?,?,1,?)",[f,t,body,d.toISOString().replace("T"," ").slice(0,19)]);};
  im(u14,u0,"Marcus, I watched your film. Your pick-and-roll decision-making is college-ready. Lets set up an official call.",120);
  im(u0,u14,"Coach Davis! Thank you so much. I would love to talk. What time works best for you?",110);
  im(u14,u0,"How about Thursday at 4pm Central? I will send a Zoom link. Bring questions about our program.",100);
  im(u0,u14,"Thursday at 4pm works perfectly. Thank you Coach Davis, this means everything to me.",90);
  im(u15,u1,"Sarah, outstanding highlights. Your range and vision are exactly what we look for at MSU. Can we schedule a call?",200);
  im(u1,u15,"Coach Park! Yes absolutely, I would love to talk about MSU. Available any evening this week.",190);
  im(u15,u1,"Perfect. I will have my assistant reach out with official visit information. Keep playing at this level!",180);
  im(u16,u2,"DeAndre - 4.41 is elite speed. We are evaluating WRs for 2026. Send me your academic transcript.",300);
  im(u2,u16,"Coach Wilson, sending transcript now. I have a 3.5 GPA. Would love to be a Buckeye!",285);
  im(u17,u3,"Aaliyah, three-peat at state is remarkable. UCLA has been tracking your progress. Scholarship resources available.",400);
  im(u3,u17,"Coach Thomas this is a dream. UCLA has always been my top choice. When can we talk seriously?",380);
  im(u17,u3,"Lets plan for next week. Our head coach will be on the call too. We need 3.5 GPA minimum.",360);

  [[u14,u0],[u14,u6],[u14,u10],[u15,u1],[u15,u7],[u16,u2],[u16,u8],[u17,u3],[u17,u9]].forEach(([r,a])=>{try{db._db.run("INSERT OR IGNORE INTO recruiter_watchlist(recruiter_id,athlete_id)VALUES(?,?)",[r,a]);}catch(e){}});

  const inn=(uid,type,msg,fromUid,days)=>{const d=new Date();d.setDate(d.getDate()-days);db._db.run("INSERT INTO notifications(user_id,type,message,read,from_user_id,created_at)VALUES(?,?,?,0,?,?)",[uid,type,msg,fromUid,d.toISOString().replace("T"," ").slice(0,19)]);};
  inn(u0,"like","Mike Davis liked your post: Just dropped 34 points...",u14,0);
  inn(u0,"comment","Mike Davis commented: Marcus - send me your latest film.",u14,0);
  inn(u0,"follow","Mike Davis started following you",u14,1);
  inn(u0,"message","New message from Mike Davis",u14,2);
  inn(u1,"like","Lisa Park liked your post: Hat-trick in the regional finals!",u15,0);
  inn(u1,"comment","Lisa Park commented: Michigan State is watching. Keep playing like this.",u15,0);
  inn(u1,"follow","Lisa Park started following you",u15,1);
  inn(u2,"comment","James Wilson commented: DeAndre 4.41 is elite. Reaching out via DM.",u16,1);
  inn(u2,"follow","James Wilson started following you",u16,2);
  inn(u3,"like","Amanda Thomas liked your post: State champion for the THIRD consecutive year",u17,0);
  inn(u3,"comment","Amanda Thomas commented: UCLA track would love to have a conversation.",u17,0);
  inn(u3,"follow","Amanda Thomas started following you",u17,1);
  inn(u5,"like","Lisa Park liked your post: Season stats are in: 452 kills...",u15,0);
  inn(u6,"like","Mike Davis liked your post: Power forward doing power forward things.",u14,0);
  inn(u6,"comment","Mike Davis commented: Jalen - UT is evaluating bigs for 2026 class.",u14,0);
  inn(u0,"like","Jalen Harris liked your post",u6,1);
  inn(u0,"follow","Sarah Chen started following you",u1,3);

  saveDb();
  console.log("Database seeded successfully!");
}

setInterval(()=>saveDb(),5*60*1000);
process.on("exit",()=>saveDb());
process.on("SIGINT",()=>{saveDb();process.exit(0);});
process.on("SIGTERM",()=>{saveDb();process.exit(0);});

module.exports = { getDb, initDb, saveDb };
