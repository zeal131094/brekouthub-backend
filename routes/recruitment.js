const express = require('express');
const router = express.Router();
const { getDb } = require('../database/db');
const { authenticateToken } = require('../middleware/auth');

// GET /api/recruitment/athletes - search athletes (recruiter only or all for demo)
router.get('/athletes', authenticateToken, (req, res) => {
  try {
    const db = getDb();
    const { sport, grade, gender, min_gpa, min_height, search } = req.query;

    let query = `
      SELECT u.*,
        (SELECT COUNT(*) FROM follows WHERE following_id = u.id) as follower_count,
        (SELECT COUNT(*) FROM posts WHERE user_id = u.id) as post_count,
        (SELECT COUNT(*) FROM recruiter_watchlist WHERE recruiter_id = ? AND athlete_id = u.id) as on_watchlist
      FROM users u
      WHERE u.role = 'player'
    `;
    const params = [req.user.id];

    if (sport) {
      query += ' AND u.sport = ?';
      params.push(sport);
    }

    if (grade) {
      query += ' AND u.grade_level = ?';
      params.push(grade);
    }

    if (gender) {
      query += ' AND u.gender = ?';
      params.push(gender);
    }

    if (min_gpa) {
      query += ' AND u.gpa >= ?';
      params.push(parseFloat(min_gpa));
    }

    if (search) {
      query += ' AND (u.first_name LIKE ? OR u.last_name LIKE ? OR u.school LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s);
    }

    query += ' ORDER BY u.gpa DESC NULLS LAST, u.verified DESC';

    const athletes = db.prepare(query).all(...params);

    // Remove sensitive data for non-recruiters
    const result = athletes.map(a => {
      const { password_hash, ...athlete } = a;
      return athlete;
    });

    res.json(result);
  } catch (err) {
    console.error('Athletes error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/recruitment/watchlist/:athleteId - toggle watchlist
router.post('/watchlist/:athleteId', authenticateToken, (req, res) => {
  if (req.user.role !== 'recruiter') {
    return res.status(403).json({ error: 'Only recruiters can manage watchlists' });
  }

  try {
    const db = getDb();
    const athleteId = parseInt(req.params.athleteId);

    const athlete = db.prepare('SELECT id FROM users WHERE id = ? AND role = "player"').get(athleteId);
    if (!athlete) {
      return res.status(404).json({ error: 'Athlete not found' });
    }

    const existing = db.prepare(
      'SELECT id FROM recruiter_watchlist WHERE recruiter_id = ? AND athlete_id = ?'
    ).get(req.user.id, athleteId);

    let onWatchlist;
    if (existing) {
      db.prepare('DELETE FROM recruiter_watchlist WHERE id = ?').run(existing.id);
      onWatchlist = false;
    } else {
      db.prepare('INSERT INTO recruiter_watchlist (recruiter_id, athlete_id) VALUES (?, ?)').run(req.user.id, athleteId);
      onWatchlist = true;
    }

    res.json({ onWatchlist });
  } catch (err) {
    console.error('Watchlist toggle error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/recruitment/watchlist
router.get('/watchlist', authenticateToken, (req, res) => {
  if (req.user.role !== 'recruiter') {
    return res.status(403).json({ error: 'Only recruiters can view watchlists' });
  }

  try {
    const db = getDb();

    const athletes = db.prepare(`
      SELECT u.*, rw.created_at as added_at,
        (SELECT COUNT(*) FROM posts WHERE user_id = u.id) as post_count,
        (SELECT COUNT(*) FROM follows WHERE following_id = u.id) as follower_count
      FROM recruiter_watchlist rw
      JOIN users u ON rw.athlete_id = u.id
      WHERE rw.recruiter_id = ?
      ORDER BY rw.created_at DESC
    `).all(req.user.id);

    const result = athletes.map(a => {
      const { password_hash, ...athlete } = a;
      return { ...athlete, on_watchlist: 1 };
    });

    res.json(result);
  } catch (err) {
    console.error('Watchlist error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/recruitment/updates
router.get('/updates', authenticateToken, (req, res) => {
  try {
    const db = getDb();

    let query = `
      SELECT ru.*,
        u.first_name, u.last_name, u.sport as recruiter_sport, u.avatar_url, u.school, u.verified
      FROM recruiter_updates ru
      JOIN users u ON ru.recruiter_id = u.id
      WHERE 1=1
    `;
    const params = [];

    // Filter by user's sport if they're an athlete
    if (req.user.role === 'player' || req.user.role === 'parent') {
      const userInfo = db.prepare('SELECT sport FROM users WHERE id = ?').get(req.user.id);
      if (userInfo && userInfo.sport) {
        query += " AND (ru.sport = ? OR ru.sport = 'General')";
        params.push(userInfo.sport);
      }
    }

    query += ' ORDER BY ru.created_at DESC';

    const updates = db.prepare(query).all(...params);

    res.json(updates);
  } catch (err) {
    console.error('Updates error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
