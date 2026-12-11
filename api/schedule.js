// LCK 경기 일정을 리그 위키(Leaguepedia) 공개 데이터에서 가져와 앱 형식으로 바꿔 주는 서버 함수.
// 결과는 Vercel이 10분 동안 저장해 두었다가 다시 가져온다(매번 위키에 부담을 주지 않도록).

const TEAM_KEYS = [
  ['t1', ['t1']],
  ['gen', ['gen.g', 'geng']],
  ['hle', ['hanwha']],
  ['dk', ['dplus', 'dwg', 'damwon']],
  ['kt', ['kt rolster', 'kt ']],
  ['drx', ['drx']],
  ['bfx', ['fearx', 'bnk']],
  ['ns', ['nongshim', 'redforce']],
  ['bro', ['brion']],
  ['dnf', ['freecs', 'soopers', 'dn ']],
];

function teamId(name) {
  const n = String(name || '').toLowerCase().trim();
  if (n === 't1' || n.startsWith('t1 ')) return 't1';
  if (n.startsWith('kt')) return 'kt';
  if (n.startsWith('dn ') || n.includes('freecs') || n.includes('soopers')) return 'dnf';
  for (const [id, keys] of TEAM_KEYS) {
    if (['t1', 'kt', 'dnf'].includes(id)) continue;
    if (keys.some((k) => n.includes(k))) return id;
  }
  return null;
}

// 경기가 없을 때 보여줄 LCK 행사(비시즌용)
const EVENTS = [
  { date: '2026-12-16', title: '2026 LCK 어워드', place: '서울 치지직 롤파크', note: '올해의 선수·포지션별 올해의 선수 시상' },
];

function kst(dateUtc) {
  const d = new Date(dateUtc.getTime() + 9 * 3600 * 1000);
  const p = (x) => String(x).padStart(2, '0');
  return {
    date: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`,
    time: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`,
  };
}

function stageName(overview, tab) {
  const o = String(overview || '');
  let s = 'LCK';
  if (/Play-?In/i.test(o)) s = 'LCK 플레이-인';
  else if (/Cup/i.test(o)) s = 'LCK컵';
  else if (/Playoffs/i.test(o)) s = 'LCK 플레이오프';
  else if (/Road to MSI/i.test(o)) s = 'LCK 로드 투 MSI';
  else if (/Season/i.test(o)) s = 'LCK 정규 시즌';
  return tab ? `${s} · ${tab}` : s;
}

module.exports = async (req, res) => {
  const now = new Date();
  // 확인용: ?from=2026-09-01 처럼 주면 그 날짜부터 가져온다(평소엔 3일 전부터)
  const q = (req.query && req.query.from) || '';
  const recent = !!(req.query && req.query.recent);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(q) ? q + ' 00:00:00' : new Date(now.getTime() - 3 * 24 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  const params = new URLSearchParams({
    action: 'cargoquery',
    format: 'json',
    tables: 'MatchSchedule',
    fields: 'Team1,Team2,DateTime_UTC,Team1Score,Team2Score,Winner,BestOf,OverviewPage,Tab',
    where: recent ? `OverviewPage LIKE "LCK/%" AND DateTime_UTC < "${new Date().toISOString().slice(0, 19).replace('T', ' ')}"` : `OverviewPage LIKE "LCK/%" AND DateTime_UTC >= "${from}"`,
    order_by: recent ? 'DateTime_UTC DESC' : 'DateTime_UTC ASC',
    limit: recent ? '12' : '80',
  });

  let matches = [];
  let ok = false;
  try {
    const r = await fetch('https://lol.fandom.com/api.php?' + params.toString(), {
      headers: { 'User-Agent': 'LCK-Lounge-student-prototype/1.0 (school UX project)' },
    });
    if (r.ok) {
      const j = await r.json();
      ok = Array.isArray(j.cargoquery);
      for (const row of j.cargoquery || []) {
        const m = row.title || {};
        const a = teamId(m.Team1), b = teamId(m.Team2);
        const raw = m['DateTime UTC'] || m.DateTime_UTC;
        if (!a || !b || !raw) continue;
        const start = new Date(String(raw).replace(' ', 'T') + 'Z');
        if (isNaN(start)) continue;
        const bo = parseInt(m.BestOf, 10) || 3;
        const s1 = m.Team1Score === '' || m.Team1Score == null ? null : Number(m.Team1Score);
        const s2 = m.Team2Score === '' || m.Team2Score == null ? null : Number(m.Team2Score);
        let state = 'upcoming';
        if (m.Winner) state = 'done';
        else if (now >= start && now < new Date(start.getTime() + bo * 75 * 60 * 1000)) state = 'live';
        const { date, time } = kst(start);
        matches.push({ date, time, a, b, home: a, away: b, venue: '치지직 롤파크 LCK 아레나', start: start.toISOString(), state, score: s1 == null || s2 == null ? null : [s1, s2], stage: stageName(m.OverviewPage, m.Tab), bo });
      }
    }
  } catch (e) {
    ok = false;
  }

  const body = {
    updatedAt: now.toISOString(),
    source: 'Leaguepedia (lol.fandom.com)',
    ok,
    status: matches.length ? 'season' : 'offseason',
    headline: matches.length ? 'LCK 경기 일정' : '2027 시즌 준비 중 · LCK컵 일정 발표 전',
    matches,
    events: EVENTS,
  };
  res.setHeader('Cache-Control', q ? 'no-store' : 's-maxage=600, stale-while-revalidate=300');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).send(JSON.stringify(body));
};
