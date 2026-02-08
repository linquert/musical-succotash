/**
 * Analytics Repository
 * All analytics and event tracking operations
 */
class AnalyticsRepository {
  constructor(postgres) {
    this.db = postgres;
  }

  /**
   * Track an analytics event
   */
  async trackEvent(data) {
    const {
      userId = null,
      sessionId = null,
      eventType,
      eventCategory,
      eventData = {}
    } = data;

    const query = `
      INSERT INTO analytics_events (
        user_id,
        session_id,
        event_type,
        event_category,
        event_data
      )
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `;

    const result = await this.db.query(query, [
      userId,
      sessionId,
      eventType,
      eventCategory,
      JSON.stringify(eventData)
    ]);

    return result.rows[0];
  }

  /**
   * Get events for a user
   */
  async getUserEvents(userId, options = {}) {
    const {
      eventType = null,
      eventCategory = null,
      limit = 100,
      offset = 0,
      startDate = null,
      endDate = null
    } = options;

    let query = `
      SELECT * FROM analytics_events
      WHERE user_id = $1
    `;

    const params = [userId];
    let paramCount = 2;

    if (eventType) {
      query += ` AND event_type = $${paramCount}`;
      params.push(eventType);
      paramCount++;
    }

    if (eventCategory) {
      query += ` AND event_category = $${paramCount}`;
      params.push(eventCategory);
      paramCount++;
    }

    if (startDate) {
      query += ` AND created_at >= $${paramCount}`;
      params.push(startDate);
      paramCount++;
    }

    if (endDate) {
      query += ` AND created_at <= $${paramCount}`;
      params.push(endDate);
      paramCount++;
    }

    query += ` ORDER BY created_at DESC`;
    query += ` LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    params.push(limit, offset);

    const result = await this.db.query(query, params);
    return result.rows;
  }

  /**
   * Get event counts
   */
  async getEventCounts(options = {}) {
    const {
      eventType = null,
      eventCategory = null,
      userId = null,
      startDate = null,
      endDate = null,
      groupBy = 'event_type'
    } = options;

    const validGroupBy = ['event_type', 'event_category', 'user_id', 'DATE(created_at)'];
    const safeGroupBy = validGroupBy.includes(groupBy) ? groupBy : 'event_type';

    let query = `
      SELECT ${safeGroupBy} as group_key, COUNT(*) as count
      FROM analytics_events
      WHERE 1=1
    `;

    const params = [];
    let paramCount = 1;

    if (eventType) {
      query += ` AND event_type = $${paramCount}`;
      params.push(eventType);
      paramCount++;
    }

    if (eventCategory) {
      query += ` AND event_category = $${paramCount}`;
      params.push(eventCategory);
      paramCount++;
    }

    if (userId) {
      query += ` AND user_id = $${paramCount}`;
      params.push(userId);
      paramCount++;
    }

    if (startDate) {
      query += ` AND created_at >= $${paramCount}`;
      params.push(startDate);
      paramCount++;
    }

    if (endDate) {
      query += ` AND created_at <= $${paramCount}`;
      params.push(endDate);
      paramCount++;
    }

    query += ` GROUP BY ${safeGroupBy}`;
    query += ` ORDER BY count DESC`;

    const result = await this.db.query(query, params);
    return result.rows;
  }

  /**
   * Get daily active users
   */
  async getDailyActiveUsers(days = 30) {
    const query = `
      SELECT 
        DATE(created_at) as date,
        COUNT(DISTINCT user_id) as active_users
      FROM analytics_events
      WHERE 
        user_id IS NOT NULL
        AND created_at >= NOW() - INTERVAL '${days} days'
      GROUP BY DATE(created_at)
      ORDER BY date DESC
    `;

    const result = await this.db.query(query);
    return result.rows;
  }

  /**
   * Get funnel metrics
   */
  async getFunnelMetrics(startDate = null, endDate = null) {
    let dateFilter = '';
    const params = [];
    let paramCount = 1;

    if (startDate && endDate) {
      dateFilter = ` AND created_at BETWEEN $${paramCount} AND $${paramCount + 1}`;
      params.push(startDate, endDate);
    }

    const query = `
      SELECT
        COUNT(DISTINCT CASE WHEN event_type = 'session_start' THEN session_id END) as sessions_started,
        COUNT(DISTINCT CASE WHEN event_type = 'enter_queue' THEN session_id END) as entered_queue,
        COUNT(DISTINCT CASE WHEN event_type = 'match_found' THEN session_id END) as matches_found,
        COUNT(DISTINCT CASE WHEN event_type = 'conversation_started' THEN session_id END) as conversations_started,
        COUNT(DISTINCT CASE WHEN event_type = 'revealed' THEN session_id END) as reveals,
        COUNT(DISTINCT CASE WHEN event_type = 'conversation_rated' THEN user_id END) as rated_conversations
      FROM analytics_events
      WHERE 1=1 ${dateFilter}
    `;

    const result = await this.db.query(query, params);
    return result.rows[0];
  }

  /**
   * Get retention metrics
   */
  async getRetentionMetrics() {
    const query = `
      WITH first_sessions AS (
        SELECT 
          user_id,
          DATE(MIN(created_at)) as first_day
        FROM analytics_events
        WHERE event_type = 'session_start' AND user_id IS NOT NULL
        GROUP BY user_id
      ),
      return_sessions AS (
        SELECT 
          fs.user_id,
          fs.first_day,
          DATE(ae.created_at) as return_day,
          DATE(ae.created_at) - fs.first_day as days_since_first
        FROM first_sessions fs
        JOIN analytics_events ae ON fs.user_id = ae.user_id
        WHERE 
          ae.event_type = 'session_start'
          AND DATE(ae.created_at) > fs.first_day
      )
      SELECT
        days_since_first,
        COUNT(DISTINCT user_id) as returned_users
      FROM return_sessions
      WHERE days_since_first <= 30
      GROUP BY days_since_first
      ORDER BY days_since_first
    `;

    const result = await this.db.query(query);
    return result.rows;
  }

  /**
   * Get average session duration
   */
  async getAverageSessionDuration(days = 7) {
    const query = `
      WITH session_durations AS (
        SELECT
          session_id,
          MIN(created_at) as session_start,
          MAX(created_at) as session_end,
          EXTRACT(EPOCH FROM (MAX(created_at) - MIN(created_at))) as duration_seconds
        FROM analytics_events
        WHERE 
          session_id IS NOT NULL
          AND created_at >= NOW() - INTERVAL '${days} days'
        GROUP BY session_id
        HAVING COUNT(*) > 1
      )
      SELECT
        AVG(duration_seconds) as avg_duration_seconds,
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY duration_seconds) as median_duration_seconds,
        MAX(duration_seconds) as max_duration_seconds
      FROM session_durations
    `;

    const result = await this.db.query(query);
    return result.rows[0];
  }

  /**
   * Get top event sources
   */
  async getTopEventSources(eventType, limit = 10) {
    const query = `
      SELECT
        event_data->>'source' as source,
        COUNT(*) as count
      FROM analytics_events
      WHERE 
        event_type = $1
        AND event_data ? 'source'
      GROUP BY event_data->>'source'
      ORDER BY count DESC
      LIMIT $2
    `;

    const result = await this.db.query(query, [eventType, limit]);
    return result.rows;
  }

  /**
   * Delete old events (cleanup)
   */
  async deleteOldEvents(daysToKeep = 90) {
    const query = `
      DELETE FROM analytics_events
      WHERE created_at < NOW() - INTERVAL '${daysToKeep} days'
      RETURNING COUNT(*) as deleted_count
    `;

    const result = await this.db.query(query);
    return result.rows[0]?.deleted_count || 0;
  }

  /**
   * Get analytics summary
   */
  async getSummary(days = 30) {
    const funnel = await this.getFunnelMetrics();
    const dau = await this.getDailyActiveUsers(days);
    const sessionDuration = await this.getAverageSessionDuration(days);

    return {
      funnel,
      dailyActiveUsers: dau,
      sessionDuration
    };
  }
}

module.exports = AnalyticsRepository;