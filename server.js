'use strict';

const express = require('express');
const cors = require('cors');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

// ============ 数据库初始化 ============
const Database = require('better-sqlite3');
const db = new Database('meeting.db');

// 初始化表
db.exec(`
  CREATE TABLE IF NOT EXISTS activities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    time TEXT NOT NULL,
    location TEXT NOT NULL,
    cols INTEGER DEFAULT 1,
    admin_pwd TEXT DEFAULT 'admin888',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY,
    act_id TEXT NOT NULL,
    name TEXT NOT NULL,
    FOREIGN KEY (act_id) REFERENCES activities(id)
  );

  CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY,
    act_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    member_name TEXT NOT NULL,
    sign_time INTEGER NOT NULL,
    device_id TEXT,
    proxy_name TEXT,
    ip_address TEXT,
    FOREIGN KEY (act_id) REFERENCES activities(id),
    FOREIGN KEY (member_id) REFERENCES members(id)
  );

  CREATE INDEX IF NOT EXISTS idx_members_act ON members(act_id);
  CREATE INDEX IF NOT EXISTS idx_records_act ON records(act_id);
`);

// ============ Express 配置 ============
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ============ 工具函数 ============
function fmtTime(ts) {
  if (!ts) return '--';
  const d = new Date(ts);
  const p2 = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate())
    + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
}

// ============ API 路由 ============

// 根路径 → 返回前端页面
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// --- 管理员接口 ---

// 登录验证
app.post('/api/admin/login', (req, res) => {
  const { actId, pwd } = req.body;
  const act = db.prepare('SELECT * FROM activities WHERE id = ?').get(actId);
  if (!act) return res.json({ ok: false, msg: '活动不存在' });
  if (act.admin_pwd !== pwd) return res.json({ ok: false, msg: '密码错误' });
  res.json({ ok: true, actId, name: act.name, time: act.time, location: act.location, cols: act.cols });
});

// 创建活动
app.post('/api/admin/activity', (req, res) => {
  const { name, time, location, cols, adminPwd, members } = req.body;
  if (!name || !time || !location || !members || !members.length) {
    return res.json({ ok: false, msg: '缺少必填字段' });
  }
  if (members.length > 100) {
    return res.json({ ok: false, msg: '参会人数不能超过100人' });
  }
  const actId = uuidv4();
  const now = Date.now();
  db.prepare('INSERT INTO activities (id,name,time,location,cols,admin_pwd,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(actId, name, time, location, cols || 1, adminPwd || 'admin888', now);

  const insertMember = db.prepare('INSERT INTO members (id,act_id,name) VALUES (?,?,?)');
  members.forEach(m => insertMember.run(uuidv4(), actId, m.trim()));

  res.json({ ok: true, actId });
});

// 获取活动列表
app.get('/api/admin/activities', (req, res) => {
  const acts = db.prepare('SELECT id,name,time,location,cols,created_at FROM activities ORDER BY created_at DESC').all();
  const result = acts.map(a => {
    const total = db.prepare('SELECT COUNT(*) as c FROM members WHERE act_id = ?').get(a.id).c;
    const signed = db.prepare('SELECT COUNT(*) as c FROM records WHERE act_id = ?').get(a.id).c;
    return { ...a, total, signed };
  });
  res.json({ ok: true, activities: result });
});

// 获取单个活动详情（含名单）
app.get('/api/admin/activity/:id', (req, res) => {
  const act = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id);
  if (!act) return res.json({ ok: false, msg: '活动不存在' });
  const members = db.prepare('SELECT * FROM members WHERE act_id = ?').all(req.params.id);
  const records = db.prepare('SELECT * FROM records WHERE act_id = ?').all(req.params.id);
  res.json({ ok: true, act, members, records });
});

// 修改管理员密码
app.post('/api/admin/activity/:id/pwd', (req, res) => {
  const { oldPwd, newPwd } = req.body;
  const act = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id);
  if (!act) return res.json({ ok: false, msg: '活动不存在' });
  if (act.admin_pwd !== oldPwd) return res.json({ ok: false, msg: '原密码错误' });
  if (!newPwd || newPwd.length < 4) return res.json({ ok: false, msg: '新密码长度至少4位' });
  db.prepare('UPDATE activities SET admin_pwd = ? WHERE id = ?').run(newPwd, req.params.id);
  res.json({ ok: true });
});

// 删除活动
app.delete('/api/admin/activity/:id', (req, res) => {
  const { pwd } = req.query;
  const act = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id);
  if (!act) return res.json({ ok: false, msg: '活动不存在' });
  if (act.admin_pwd !== pwd) return res.json({ ok: false, msg: '密码错误' });
  db.prepare('DELETE FROM records WHERE act_id = ?').run(req.params.id);
  db.prepare('DELETE FROM members WHERE act_id = ?').run(req.params.id);
  db.prepare('DELETE FROM activities WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// 获取活动统计数据
app.get('/api/admin/activity/:id/stats', (req, res) => {
  const act = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id);
  if (!act) return res.json({ ok: false, msg: '活动不存在' });
  const members = db.prepare('SELECT * FROM members WHERE act_id = ?').all(req.params.id);
  const records = db.prepare('SELECT * FROM records WHERE act_id = ?').all(req.params.id);
  const result = members.map(m => {
    const rec = records.find(r => r.member_id === m.id);
    return {
      memberId: m.id,
      memberName: m.name,
      signed: !!rec,
      signTime: rec ? fmtTime(rec.sign_time) : null,
      deviceId: rec ? rec.device_id : null,
      proxyName: rec ? rec.proxy_name : null
    };
  });
  res.json({ ok: true, act, total: members.length, signed: records.length, list: result });
});

// 导出Excel
app.get('/api/admin/activity/:id/export', (req, res) => {
  const act = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id);
  if (!act) return res.status(404).json({ ok: false, msg: '活动不存在' });
  const members = db.prepare('SELECT * FROM members WHERE act_id = ?').all(req.params.id);
  const records = db.prepare('SELECT * FROM records WHERE act_id = ?').all(req.params.id);

  // 生成 CSV（Excel可直接打开）
  const rows = [['活动名称', '活动时间', '活动地点', '参会人姓名', '签到状态', '签到时间', '设备标识', '代签人']];
  members.forEach(m => {
    const rec = records.find(r => r.member_id === m.id);
    rows.push([
      act.name, act.time, act.location, m.name,
      rec ? '已签到' : '未签到',
      rec ? fmtTime(rec.sign_time) : '',
      rec ? (rec.device_id || '') : '',
      rec && rec.proxy_name ? rec.proxy_name + ' (代签)' : ''
    ]);
  });

  const csv = rows.map(r => r.map(c => `"${(c || '').toString().replace(/"/g, '""')}"`).join(',')).join('\n');
  const filename = `${act.name}_签到记录_${new Date().toISOString().slice(0, 10)}.csv`;
  res.setHeader('Content-Type', 'text/csv;charset=utf-8-sig');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
  res.send('\ufeff' + csv);
});

// --- 参会者接口 ---

// 获取活动信息（扫码后调用）
app.get('/api/signin/:actId', (req, res) => {
  const act = db.prepare('SELECT id,name,time,location,cols FROM activities WHERE id = ?').get(req.params.actId);
  if (!act) return res.json({ ok: false, msg: '活动不存在或已关闭' });
  const members = db.prepare('SELECT id,name FROM members WHERE act_id = ?').all(req.params.actId);
  const records = db.prepare('SELECT member_id,sign_time,proxy_name FROM records WHERE act_id = ?').all(req.params.actId);
  const signedMap = {};
  records.forEach(r => { signedMap[r.member_id] = { signTime: fmtTime(r.sign_time), proxyName: r.proxy_name }; });
  res.json({ ok: true, act, members, signedMap });
});

// 签到提交
app.post('/api/signin/:actId', (req, res) => {
  const { memberId, memberName, deviceId, proxyName } = req.body;
  const actId = req.params.actId;
  const act = db.prepare('SELECT * FROM activities WHERE id = ?').get(actId);
  if (!act) return res.json({ ok: false, msg: '活动不存在' });

  // 防重
  const existing = db.prepare('SELECT * FROM records WHERE act_id = ? AND member_id = ?').get(actId, memberId);
  if (existing) {
    return res.json({
      ok: false,
      already: true,
      signTime: fmtTime(existing.sign_time),
      proxyName: existing.proxy_name
    });
  }

  const recId = uuidv4();
  const now = Date.now();
  const ip = req.ip || req.connection.remoteAddress || '';
  db.prepare(
    'INSERT INTO records (id,act_id,member_id,member_name,sign_time,device_id,proxy_name,ip_address) VALUES (?,?,?,?,?,?,?,?)'
  ).run(recId, actId, memberId, memberName, now, deviceId || null, proxyName || null, ip);

  res.json({ ok: true, signTime: fmtTime(now) });
});

// ============ 启动 ============
app.listen(PORT, () => {
  console.log(`会议签到服务器已启动：http://localhost:${PORT}`);
  console.log('按 Ctrl+C 停止服务器');
});
