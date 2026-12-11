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
    // 정규 시즌: 'Rounds 3-4'(1~4라운드 누적 전적, 그룹 안 순위)가 있으면 그것을, 없으면 'Rounds 1-2'를 쓴다.
    // 3~4라운드는 1~2라운드 상위 5팀(레전드 그룹)과 하위 5팀(라이즈 그룹)으로 나뉘므로 라이즈 그룹은 순위에 5를 더한다.
    const r12 = rows.filter((r) => /Rounds 1-2$/.test(r.OverviewPage));
    const r34 = rows.filter((r) => /Rounds 3-4$/.test(r.OverviewPage));
    const top5 = new Set(r12.filter((r) => parseInt(r.Place, 10) <= 5).map((r) => teamId(r.Team)));
    const use = r34.length ? r34 : r12;
    out.stage = r34.length ? '정규 시즌 최종' : r12.length ? '정규 시즌 1~2라운드' : '';
    for (const r of use) {
      const id = teamId(r.Team);
      if (!id) continue;
      const p = parseInt(r.Place, 10) || null;
      out.teams[id] = {
        w: Number(r.WinSeries) || 0, l: Number(r.LossSeries) || 0,
        gw: Number(r.WinGames) || 0, gl: Number(r.LossGames) || 0,
        place: p && r34.length && !top5.has(id) ? p + 5 : p,
      };
    }
    // 팀별 최근 5경기(이번 시즌, 결과가 난 경기만)
    const ms = await cargo({
      tables: 'MatchSchedule',
      fields: 'Team1,Team2,Team1Score,Team2Score,Winner,DateTime_UTC,OverviewPage',
      where: `OverviewPage LIKE "LCK/${season} Season%" AND Winner IS NOT NULL AND Winner != ""`,
      order_by: 'DateTime_UTC DESC',
      limit: '400',
    });
    out.form = {};
    for (const m of ms) {
      const a = teamId(m.Team1), b = teamId(m.Team2);
      if (!a || !b) continue;
      const s1 = Number(m.Team1Score), s2 = Number(m.Team2Score);
      const raw = m['DateTime UTC'] || m.DateTime_UTC || '';
      const d = new Date(String(raw).replace(' ', 'T') + 'Z');
      const date = isNaN(d) ? '' : new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
      const winA = String(m.Winner) === '1';
      for (const [me, op, my, their, win] of [[a, b, s1, s2, winA], [b, a, s2, s1, !winA]]) {
        const list = (out.form[me] = out.form[me] || []);
        if (list.length < 5) list.push({ r: win ? 'W' : 'L', op, score: [my, their], date });
      }
    }
    out.ok = Object.keys(out.teams).length > 0;
  } catch (e) {
    out.error = String(e.message || e);
  }
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=600');
  res.status(200).json(out);
};
