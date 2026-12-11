// LCK 팀 성적(순위·전적·세트 득실)을 리그 위키(Leaguepedia) 순위표에서 가져온다.
// 결과는 Vercel이 1시간 동안 저장해 두었다가 다시 가져온다.

function teamId(name) {
  const n = String(name || '').toLowerCase().trim();
  if (n === 't1' || n.startsWith('t1 ')) return 't1';
  if (n.startsWith('kt')) return 'kt';
  if (n.startsWith('dn ') || n.includes('freecs') || n.includes('soopers')) return 'dnf';
  const keys = [['gen.g', 'gen'], ['hanwha', 'hle'], ['dplus', 'dk'], ['drx', 'drx'], ['fearx', 'bfx'], ['nongshim', 'ns'], ['brion', 'bro']];
  for (const [k, v] of keys) if (n.includes(k)) return v;
  return null;
}

async function cargo(params) {
  const r = await fetch('https://lol.fandom.com/api.php?' + new URLSearchParams({ action: 'cargoquery', format: 'json', ...params }), {
    headers: { 'User-Agent': 'LCK-Lounge-student-prototype/1.0 (school UX project)' },
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  if (j.error) throw new Error(j.error.info || 'cargo error');
  return (j.cargoquery || []).map((x) => x.title || {});
}

module.exports = async (req, res) => {
  const season = /^\d{4}$/.test(String(req.query && req.query.season)) ? req.query.season : '2026';
  const debug = req.query && req.query.debug;
  let out = { season, ok: false, teams: {} };
  try {
    const rows = await cargo({
      tables: 'Standings',
      fields: 'OverviewPage,Team,Place,WinSeries,LossSeries,WinGames,LossGames',
      where: `OverviewPage LIKE "LCK/${season} Season%"`,
      limit: '200',
    });
    if (debug) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(rows);
    }
    out.rows = rows.length;
    // 정규 시즌 순위표만 사용 (컵·플레이오프·로드 투 MSI 제외)
    const reg = rows.filter((r) => /Season/.test(r.OverviewPage) && !/Cup|Playoffs|Road|Play-In/i.test(r.OverviewPage));
    for (const r of reg) {
      const id = teamId(r.Team);
      if (!id) continue;
      const cur = out.teams[id] || { w: 0, l: 0, gw: 0, gl: 0, place: null };
      cur.w += Number(r.WinSeries) || 0;
      cur.l += Number(r.LossSeries) || 0;
      cur.gw += Number(r.WinGames) || 0;
      cur.gl += Number(r.LossGames) || 0;
      const p = parseInt(r.Place, 10);
      if (p) cur.place = p;
      out.teams[id] = cur;
    }
    out.ok = Object.keys(out.teams).length > 0;
  } catch (e) {
    out.error = String(e.message || e);
  }
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=600');
  res.status(200).json(out);
};
