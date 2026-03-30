const express = require('express');
const router = express.Router();
const { getDb } = require('../database/db');
const { authenticateToken } = require('../middleware/auth');

// GET /api/posts/feed
router.get('/feed', authenticateToken, (req, res) => {
  try {
    const db = getDb();
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const offset = (page - 1) * limit;

    const posts = db.prepare(`
      SELECT
        p.*,
        u.first_name, u.last_name, u.role, u.sport as user_sport, u.avatar_url, u.verified,
        u.school, u.grade_level,
        COUNT(DISTINCT CASE WHEN i.type = 'like' THEN i.id END) as like_count,
        COUNT(DISTINCT CASE WHEN i.type = 'comment' THEN i.id END) as comment_count,
        MAX(CASE WHEN i.type = 'like' AND i.user_id = ? THEN 1 ELSE 0 END) as is_liked
      FROM posts p
      JOIN users u ON p.user_id = u.id
      LEFT JOIN interactions i ON p.id = i.post_id
      GROUP BY p.id
      ORDER BY p.created_at DESC
      LIMIT ? OFFSET ?
    `).all(req.user.id, limit, offset);

    const total = db.prepare('SELECT COUNT(*) as count FROM posts').get();

    res.json({
      posts,
      pagination: {
        page,
        limit,
        total: total.count,
        pages: Math.ceil(total.count / limit)
      }
    });
  } catch (err) {
    console.error('Feed error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/posts/top10
router.get('/top10', authenticateToken, (req, res) => {
  try {
    const db = getDb();

    const posts = db.prepare(`
      SELECT
        p.*,
        u.first_name, u.last_name, u.role, u.sport as user_sport, u.avatar_url, u.verified,
        u.school, u.grade_level,
        COUNT(DISTINCT CASE WHEN i.type = 'like' THEN i.id END) as like_count,
        COUNT(DISTINCT CASE WHEN i.type = 'comment' THEN i.id END) as comment_count,
        MAX(CASE WHEN i.type = 'like' AND i.user_id = ? THEN 1 ELSE 0 END) as is_liked,
        (COUNT(DISTINCT CASE WHEN i.type = 'like' THEN i.id END) * 3 +
         COUNT(DISTINCT CASE WHEN i.type = 'comment' THEN i.id END) * 5 +
         p.views * 1) as engagement_score
      FROM posts p
      JOIN users u ON p.user_id = u.id
      LEFT JOIN interactions i ON p.id = i.post_id
      GROUP BY p.id
      ORDER BY engagement_score DESC
      LIMIT 10
    `).all(req.user.id);

    res.json(posts);
  } catch (err) {
    console.error('Top10 error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/posts
router.post('/', authenticateToken, (req, res) => {
  const { content, media_url, media_type, sport_tag, hashtags } = req.body;

  if (!content || content.trim() === '') {
    return res.status(400).json({ error: 'Content is required' });
  }

  try {
    const db = getDb();

    const result = db.prepare(`
      INSERT INTO posts (user_id, content, media_url, media_type, sport_tag, hashtags, views)
      VALUES (?, ?, ?, ?, ?, ?, 0)
    `).run(req.user.id, content.trim(), media_url || null, media_type || null, sport_tag || null, hashtags || null);

    const post = db.prepare(`
      SELECT p.*, u.first_name, u.last_name, u.role, u.sport as user_sport, u.avatar_url, u.verified
      FROM posts p
      JOIN users u ON p.user_id = u.id
      WHERE p.id = ?
    `).get(result.lastInsertRowid);

    res.status(201).json({ ...post, like_count: 0, comment_count: 0, is_liked: 0 });
  } catch (err) {
    console.error('Create post error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/posts/:id/like
router.post('/:id/like', authenticateToken, (req, res) => {
  try {
    const db = getDb();
    const postId = parseInt(req.params.id);

    const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }

    const existingLike = db.prepare(
      'SELECT id FROM interactions WHERE post_id = ? AND user_id = ? AND type = "like"'
    ).get(postId, req.user.id);

    let liked;
    if (existingLike) {
      db.prepare('DELETE FROM interactions WHERE id = ?').run(existingLike.id);
      liked = false;
    } else {
      db.prepare(
        'INSERT INTO interactions (post_id, user_id, type) VALUES (?, ?, "like")'
      ).run(postId, req.user.id);
      liked = true;
    }

    const likeCount = db.prepare(
      'SELECT COUNT(*) as count FROM interactions WHERE post_id = ? AND type = "like"'
    ).get(postId);

    res.json({ liked, like_count: likeCount.count });
  } catch (err) {
    console.error('Like error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/posts/:id/comment
router.post('/:id/comment', authenticateToken, (req, res) => {
  const { content } = req.body;

  if (!content || content.trim() === '') {
    return res.status(400).json({ error: 'Comment content is required' });
  }

  try {
    const db = getDb();
    const postId = parseInt(req.params.id);

    const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }

    const result = db.prepare(
      'INSERT INTO interactions (post_id, user_id, type, content) VALUES (?, ?, "comment", ?)'
    ).run(postId, req.user.id, content.trim());

    const comment = db.prepare(`
      SELECT i.*, u.first_name, u.last_name, u.avatar_url, u.role, u.sport as user_sport
      FROM interactions i
      JOIN users u ON i.user_id = u.id
      WHERE i.id = ?
    `).get(result.lastInsertRowid);

    res.status(201).json(comment);
  } catch (err) {
    console.error('Comment error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/posts/:id/comments
router.get('/:id/comments', authenticateToken, (req, res) => {
  try {
    const db = getDb();
    const postId = parseInt(req.params.id);

    const comments = db.prepare(`
      SELECT i.*, u.first_name, u.last_name, u.avatar_url, u.role, u.sport as user_sport
      FROM interactions i
      JOIN users u ON i.user_id = u.id
      WHERE i.post_id = ? AND i.type = 'comment'
      ORDER BY i.created_at ASC
    `).all(postId);

    res.json(comments);
  } catch (err) {
    console.error('Comments error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
