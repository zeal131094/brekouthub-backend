const fs = require('fs');
const path = require('path');
const dbPath = path.join(__dirname, 'db.js');
const lines = [];

// Post helper
lines.push('');
lines.push('  const ip=(uid,c,mu,mt,st,ht,v,h)=>{const d=new Date();d.setHours(d.getHours()-h);db._db.run("INSERT INTO posts(user_id,content,media_url,media_type,sport_tag,hashtags,view_count,created_at)VALUES(?,?,?,?,?,?,?,?)",[uid,c,mu,mt,st,ht,v,d.toISOString().replace("T"," ").slice(0,19)]);return rowsToObjects(db._db.exec("SELECT last_insert_rowid() as id"))[0].id;};');

fs.appendFileSync(dbPath, lines.join('\n'), 'utf8');
console.log('Done:', fs.statSync(dbPath).size);
