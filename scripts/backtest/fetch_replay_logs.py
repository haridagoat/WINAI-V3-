"""
Downloads league-wide NBA game logs for the replay backtest (scripts/backtest/replay.js): one nba.com call per season returns every
player's line for every game, with the shooting columns the points model needs (FGM/FGA, 3PM/3PA, FTM/FTA).

    python3 scripts/backtest/fetch_replay_logs.py              # last season and this season
Writes lab_data/replay_players_<season>.json (lab_data/ is ignored by git).
"""
import json, os, sys, time
from nba_api.stats.endpoints import leaguegamelog

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = os.path.join(ROOT, 'lab_data')
sys.path.insert(0, ROOT)
import season_blend

COLS = ['PLAYER_ID', 'PLAYER_NAME', 'TEAM_ID', 'TEAM_ABBREVIATION', 'GAME_ID', 'GAME_DATE', 'MATCHUP', 'WL', 'MIN',
        'PTS', 'REB', 'AST', 'STL', 'BLK', 'TOV', 'FGM', 'FGA', 'FG3M', 'FG3A', 'FTM', 'FTA', 'PLUS_MINUS']


def fetch(season):
    for attempt in range(4):
        try:
            df = leaguegamelog.LeagueGameLog(season=season, player_or_team_abbreviation='P', season_type_all_star='Regular Season', timeout=60).get_data_frames()[0]
            rows = df[[c for c in COLS if c in df.columns]].to_dict('records')
            for r in rows:
                for k, v in list(r.items()):
                    if v != v:
                        r[k] = None
            return rows
        except Exception as e:
            print(f'  retry {attempt + 1} for {season}: {e}', flush=True)
            time.sleep(3 + attempt * 3)
    return None


def main():
    os.makedirs(OUT, exist_ok=True)
    cur = season_blend.current_nba_season()
    y = int(cur[:4])
    for season in [f"{y - 1}-{str(y)[2:]}", cur]:
        rows = fetch(season)
        if rows is None:
            print(f'{season}: FAILED', flush=True)
            sys.exit(1)
        path = os.path.join(OUT, f'replay_players_{season}.json')
        with open(path, 'w') as f:
            json.dump(rows, f, allow_nan=False)
        print(f'{season}: {len(rows)} player-games -> {os.path.relpath(path, ROOT)}', flush=True)
        time.sleep(2)


if __name__ == '__main__':
    main()
