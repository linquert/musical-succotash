/**
 * PostgreSQL Service
 * Handles connection pooling and query execution
 */
const { Pool } = require('pg');

class PostgresService {
  constructor(config) {
    this.config = {
      host: config.host || 'localhost',
      port: config.port || 5432,
      database: config.database || 'touchblue',
      user: config.user || 'touchblue_user',
      password: config.password,
      max: config.max || 20, // Max connections in pool
      idleTimeoutMillis: config.idleTimeoutMillis || 30000,
      connectionTimeoutMillis: config.connectionTimeoutMillis || 2000
    };
    
    this.pool = null;
  }

  async connect() {
    if (this.pool) {
      console.log('  ⚠️  PostgreSQL already connected');
      return;
    }

    try {
      this.pool = new Pool(this.config);
      
      // Test connection
      const client = await this.pool.connect();
      await client.query('SELECT NOW()');
      client.release();
      
      console.log(`  ✓ PostgreSQL connected (pool: ${this.config.max} connections)`);
    } catch (error) {
      console.error('Failed to connect to PostgreSQL:', error.message);
      throw error;
    }
  }

  async close() {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
      console.log('  ✓ PostgreSQL disconnected');
    }
  }

  /**
   * Execute a query
   */
  async query(text, params = []) {
    if (!this.pool) {
      throw new Error('PostgreSQL not connected');
    }

    try {
      const result = await this.pool.query(text, params);
      return result;
    } catch (error) {
      console.error('Query error:', error.message);
      console.error('Query:', text);
      console.error('Params:', params);
      throw error;
    }
  }

  /**
   * Execute a transaction
   */
  async transaction(callback) {
    if (!this.pool) {
      throw new Error('PostgreSQL not connected');
    }

    const client = await this.pool.connect();
    
    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Get pool statistics
   */
  getStats() {
    if (!this.pool) {
      return { connected: false };
    }

    return {
      connected: true,
      total: this.pool.totalCount,
      idle: this.pool.idleCount,
      waiting: this.pool.waitingCount
    };
  }

  /**
   * Health check
   */
  async healthCheck() {
    try {
      await this.query('SELECT 1');
      return { healthy: true };
    } catch (error) {
      return { healthy: false, error: error.message };
    }
  }


  /**
   * Helper: Insert and return
   */
  async insertReturning(table, data) {
    const keys = Object.keys(data);
    const values = Object.values(data);
    const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');

    const query = `
      INSERT INTO ${table} (${keys.join(', ')})
      VALUES (${placeholders})
      RETURNING *
    `;

    const result = await this.query(query, values);
    return result.rows[0];
  }

  /**
   * Helper: Update and return
   */
  async updateReturning(table, id, data) {
    const keys = Object.keys(data);
    const values = Object.values(data);
    const setClause = keys.map((key, i) => `${key} = $${i + 2}`).join(', ');

    const query = `
      UPDATE ${table}
      SET ${setClause}
      WHERE id = $1
      RETURNING *
    `;

    const result = await this.query(query, [id, ...values]);
    return result.rows[0];
  }

  /**
   * Helper: Upsert (insert or update)
   */
  async upsert(table, data, conflictColumn = 'id') {
    const keys = Object.keys(data);
    const values = Object.values(data);
    const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
    const updateClause = keys
      .filter(k => k !== conflictColumn)
      .map(k => `${k} = EXCLUDED.${k}`)
      .join(', ');

    const query = `
      INSERT INTO ${table} (${keys.join(', ')})
      VALUES (${placeholders})
      ON CONFLICT (${conflictColumn}) DO UPDATE
      SET ${updateClause}
      RETURNING *
    `;

    const result = await this.query(query, values);
    return result.rows[0];
  }
}

module.exports = PostgresService;