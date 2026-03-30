const express = require('express');
const router = express.Router();
const { getDb } = require('../database/db');
const { authenticateToken } = require('../middleware/auth');

// GET /api/businesses
router.get('/', authenticateToken, (req, res) => {
  try {
    const db = getDb();
    const { category, search } = req.query;

    let query = `
      SELECT b.*,
        COALESCE(AVG(r.rating), 0) as avg_rating,
        COUNT(r.id) as review_count
      FROM businesses b
      LEFT JOIN reviews r ON b.id = r.business_id
      WHERE 1=1
    `;
    const params = [];

    if (category && category !== 'All') {
      query += ' AND b.category = ?';
      params.push(category);
    }

    if (search) {
      query += ' AND (b.name LIKE ? OR b.description LIKE ? OR b.category LIKE ?)';
      const searchTerm = `%${search}%`;
      params.push(searchTerm, searchTerm, searchTerm);
    }

    query += ' GROUP BY b.id ORDER BY b.featured DESC, avg_rating DESC, b.verified DESC';

    const businesses = db.prepare(query).all(...params);

    res.json(businesses);
  } catch (err) {
    console.error('Businesses error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/businesses/:id
router.get('/:id', authenticateToken, (req, res) => {
  try {
    const db = getDb();
    const businessId = parseInt(req.params.id);

    const business = db.prepare(`
      SELECT b.*,
        COALESCE(AVG(r.rating), 0) as avg_rating,
        COUNT(r.id) as review_count
      FROM businesses b
      LEFT JOIN reviews r ON b.id = r.business_id
      WHERE b.id = ?
      GROUP BY b.id
    `).get(businessId);

    if (!business) {
      return res.status(404).json({ error: 'Business not found' });
    }

    const reviews = db.prepare(`
      SELECT r.*, u.first_name, u.last_name, u.avatar_url, u.sport
      FROM reviews r
      JOIN users u ON r.user_id = u.id
      WHERE r.business_id = ?
      ORDER BY r.created_at DESC
    `).all(businessId);

    res.json({ ...business, reviews });
  } catch (err) {
    console.error('Business detail error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/businesses/:id/review
router.post('/:id/review', authenticateToken, (req, res) => {
  const { rating, body } = req.body;

  if (!rating || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be between 1 and 5' });
  }

  try {
    const db = getDb();
    const businessId = parseInt(req.params.id);

    const business = db.prepare('SELECT id FROM businesses WHERE id = ?').get(businessId);
    if (!business) {
      return res.status(404).json({ error: 'Business not found' });
    }

    // Check if user already reviewed
    const existing = db.prepare(
      'SELECT id FROM reviews WHERE business_id = ? AND user_id = ?'
    ).get(businessId, req.user.id);

    if (existing) {
      // Update existing review
      db.prepare('UPDATE reviews SET rating = ?, body = ? WHERE id = ?').run(rating, body || '', existing.id);
    } else {
      db.prepare(
        'INSERT INTO reviews (business_id, user_id, rating, body) VALUES (?, ?, ?, ?)'
      ).run(businessId, req.user.id, rating, body || '');
    }

    const updatedBusiness = db.prepare(`
      SELECT COALESCE(AVG(rating), 0) as avg_rating, COUNT(*) as review_count
      FROM reviews WHERE business_id = ?
    `).get(businessId);

    res.json({ success: true, ...updatedBusiness });
  } catch (err) {
    console.error('Review error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
