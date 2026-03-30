const express = require('express');
const router = express.Router();
const { getDb } = require('../database/db');
const { authenticateToken } = require('../middleware/auth');

// GET /api/messages/conversations
router.get('/conversations', authenticateToken, (req, res) => {
  try {
    const db = getDb();

    const conversations = db.prepare(`
      SELECT
        CASE
          WHEN m.sender_id = ? THEN m.receiver_id
          ELSE m.sender_id
        END as other_user_id,
        u.first_name,
        u.last_name,
        u.avatar_url,
        u.role,
        u.sport,
        u.school,
        u.verified,
        m.content as last_message,
        m.created_at as last_message_at,
        m.sender_id,
        SUM(CASE WHEN m.receiver_id = ? AND m.read = 0 THEN 1 ELSE 0 END) as unread_count
      FROM messages m
      JOIN users u ON u.id = (
        CASE WHEN m.sender_id = ? THEN m.receiver_id ELSE m.sender_id END
      )
      WHERE m.sender_id = ? OR m.receiver_id = ?
      GROUP BY other_user_id
      ORDER BY m.created_at DESC
    `).all(req.user.id, req.user.id, req.user.id, req.user.id, req.user.id);

    res.json(conversations);
  } catch (err) {
    console.error('Conversations error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/messages/:userId
router.get('/:userId', authenticateToken, (req, res) => {
  try {
    const db = getDb();
    const otherUserId = parseInt(req.params.userId);

    // Mark messages as read
    db.prepare(`
      UPDATE messages SET read = 1
      WHERE sender_id = ? AND receiver_id = ? AND read = 0
    `).run(otherUserId, req.user.id);

    const messages = db.prepare(`
      SELECT m.*, u.first_name, u.last_name, u.avatar_url
      FROM messages m
      JOIN users u ON m.sender_id = u.id
      WHERE (m.sender_id = ? AND m.receiver_id = ?)
         OR (m.sender_id = ? AND m.receiver_id = ?)
      ORDER BY m.created_at ASC
    `).all(req.user.id, otherUserId, otherUserId, req.user.id);

    const otherUser = db.prepare(
      'SELECT id, first_name, last_name, avatar_url, role, sport, school, verified FROM users WHERE id = ?'
    ).get(otherUserId);

    res.json({ messages, otherUser });
  } catch (err) {
    console.error('Messages error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/messages/:userId
router.post('/:userId', authenticateToken, (req, res) => {
  const { content } = req.body;

  if (!content || content.trim() === '') {
    return res.status(400).json({ error: 'Message content is required' });
  }

  try {
    const db = getDb();
    const receiverId = parseInt(req.params.userId);

    const receiver = db.prepare('SELECT id FROM users WHERE id = ?').get(receiverId);
    if (!receiver) {
      return res.status(404).json({ error: 'User not found' });
    }

    const result = db.prepare(`
      INSERT INTO messages (sender_id, receiver_id, content) VALUES (?, ?, ?)
    `).run(req.user.id, receiverId, content.trim());

    const message = db.prepare(`
      SELECT m.*, u.first_name, u.last_name, u.avatar_url
      FROM messages m
      JOIN users u ON m.sender_id = u.id
      WHERE m.id = ?
    `).get(result.lastInsertRowid);

    // Create notification
    db.prepare(`
      INSERT INTO notifications (user_id, type, message, from_user_id)
      VALUES (?, 'message', ?, ?)
    `).run(receiverId, 'You have a new message', req.user.id);

    res.status(201).json(message);
  } catch (err) {
    console.error('Send message error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
