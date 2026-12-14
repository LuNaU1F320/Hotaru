import { DurableObject } from 'cloudflare:workers';

/** The list of projects on this server, filled by the rooms. Only a summary lives here. */
export class RegistryDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS projects (
      room TEXT PRIMARY KEY, name TEXT, description TEXT, targetLaunchDate TEXT,
      memberCount INTEGER, milestoneCount INTEGER, updatedAt TEXT)`);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const sql = this.ctx.storage.sql;
    if (url.pathname === '/put' && request.method === 'POST') {
      const p = await request.json();
      sql.exec(
        `INSERT INTO projects (room, name, description, targetLaunchDate, memberCount, milestoneCount, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(room) DO UPDATE SET name=excluded.name, description=excluded.description,
           targetLaunchDate=excluded.targetLaunchDate, memberCount=excluded.memberCount,
           milestoneCount=excluded.milestoneCount, updatedAt=excluded.updatedAt`,
        p.room, p.name, p.description, p.targetLaunchDate, p.memberCount, p.milestoneCount, p.updatedAt
      );
      return new Response('ok');
    }
    if (url.pathname === '/delete' && request.method === 'POST') {
      const { room } = await request.json();
      sql.exec('DELETE FROM projects WHERE room = ?', room);
      return new Response('ok');
    }
    if (url.pathname === '/list') {
      const rows = sql.exec('SELECT * FROM projects ORDER BY updatedAt DESC').toArray();
      return Response.json(rows);
    }
    return new Response('Not found', { status: 404 });
  }
}
