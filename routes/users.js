const express = require('express');
const router = express.Router();
const { getDb } = require('../database/db');
const { authenticateToken } = require('../middleware/auth');

// GET /api/users/:id
router.get('/:id', authenticateToken, (req, res) => {
  try {
    const db = getDb();
    const userId = parseInt(req.params.id);

    const user = db.prepare(`
      SELECT u.*,
        (SELECT COUNT(*) FROM follows WHERE following_id = u.id) as follower_count,
        (SELECT COUNT(*) FROM follows WHERE follower_id = u.id) as following_count,
        (SELECT COUNT(*) FROM posts WHERE user_id = u.id) as post_count,
        (SELECT COUNT(*) FROM follows WHERE follower_id = ? AND following_id = u.id) as is_following
      FROM users u
      WHERE u.id = ?
    `).get(req.user.id, userId);

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const { password_hash, ...userWithoutPassword } = user;

    // Hide sensitive info unless own profile or recruiter
    if (req.user.id !== userId && req.user.role !== 'recruiter') {
      delete userWithoutPassword.weight;
      delete userWithoutPassword.gpa;
    }

    res.json(userWithoutPassword);
  } catch (err) {
    console.error('Get user error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/users/:id
router.put('/:id', authenticateToken, (req, res) => {
  const userId = parseInt(req.params.id);

  if (req.user.id !== userId) {
    return res.status(403).json({ error: 'Cannot update another user\'s profile' });
  }

  const { first_name, last_name, bio, sport, grade_level, gender, height, weight, gpa, school } = req.body;

  try {
    const db = getDb();

    db.prepare(`
      UPDATE users SET
        first_name = COALESCE(?, first_name),
        last_name = COALESCE(?, last_name),
        bio = COALESCE(?, bio),
        sport = COALESCE(?, sport),
        grade_level = COALESCE(?, grade_level),
        gender = COALESCE(?, gender),
        height = COALESCE(?, height),
        weight = COALESCE(?, weight),
        gpa = COALESCE(?, gpa),
        school = COALESCE(?, school)
      WHERE id = ?
    `).run(first_name, last_name, bio, sport, grade_level, gender, height, weight, gpa, school, userId);

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    const { password_hash, ...userWithoutPassword } = user;

    res.json(userWithoutPassword);
  } catch (err) {
    console.error('Update user error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/users/:id/follow
router.post('/:id/follow', authenticateToken, (req, res) => {
  const userId = parseInt(req.params.id);

  if (req.user.id === userId) {
    return res.status(400).json({ error: 'Cannot follow yourself' });
  }

  try {
    const db = getDb();

    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
    if (!target) {
      return res.status(404).json({ error: 'User not found' });
    }

    const existingFollow = db.prepare(
      'SELECT id FROM follows WHERE follower_id = ? AND following_id = ?'
    ).get(req.user.id, userId);

    let following;
    if (existingFollow) {
      db.prepare('DELETE FROM follows WHERE id = ?').run(existingFollow.id);
      following = false;
    } else {
      db.prepare('INSERT INTO follows (follower_id, following_id) VALUES (?, ?)').run(req.user.id, userId);
      following = true;

      // Create notification
      db.prepare(`
        INSERT INTO notifications (user_id, type, message, from_user_id)
        VALUES (?, 'follow', ?, ?)
      `).run(userId, `Someone started following you`, req.user.id);
    }

    const followerCount = db.prepare(
      'SELECT COUNT(*) as count FROM follows WHERE following_id = ?'
    ).get(userId);

    res.json({ following, follower_count: followerCount.count });
  } catch (err) {
    console.error('Follow error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/users/:id/followers
router.get('/:id/followers', authenticateToken, (req, res) => {
  try {
    const db = getDb();
    const userId = parseInt(req.params.id);

    const followers = db.prepare(`
      SELECT u.id, u.first_name, u.last_name, u.role, u.sport, u.avatar_url, u.school, u.verified,
        (SELECT COUNT(*) FROM follows WHERE follower_id = ? AND following_id = u.id) as is_following
      FROM follows f
      JOIN users u ON f.follower_id = u.id
      WHERE f.following_id = ?
      ORDER BY f.created_at DESC
    `).all(req.user.id, userId);

    res.json(followers);
  } catch (err) {
    console.error('Followers error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/users/:id/following
router.get('/:id/following', authenticateToken, (req, res) => {
  try {
    const db = getDb();
    const userId = parseInt(req.params.id);

    const following = db.prepare(`
      SELECT u.id, u.first_name, u.last_name, u.role, u.sport, u.avatar_url, u.school, u.verified,
        (SELECT COUNT(*) FROM follows WHERE follower_id = ? AND following_id = u.id) as is_following
      FROM follows f
      JOIN users u ON f.following_id = u.id
      WHERE f.follower_id = ?
      ORDER BY f.created_at DESC
    `).all(req.user.id, userId);

    res.json(following);
  } catch (err) {
    console.error('Following error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/users/:id/posts
router.get('/:id/posts', authenticateToken, (req, res) => {
  try {
    const db = getDb();
    const userId = parseInt(req.params.id);

    const posts = db.prepare(`
      SELECT
        p.*,
        u.first_name, u.last_name, u.role, u.sport as user_sport, u.avatar_url, u.verified,
        COUNT(DISTINCT CASE WHEN i.type = 'like' THEN i.id END) as like_count,
        COUNT(DISTINCT CASE WHEN i.type = 'comment' THEN i.id END) as comment_count,
        MAX(CASE WHEN i.type = 'like' AND i.user_id = ? THEN 1 ELSE 0 END) as is_liked
      FROM posts p
      JOIN users u ON p.user_id = u.id
      LEFT JOIN interactions i ON p.id = i.post_id
      WHERE p.user_id = ?
      GROUP BY p.id
      ORDER BY p.created_at DESC
    `).all(req.user.id, userId);

    res.json(posts);
  } catch (err) {
    console.error('User posts error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
