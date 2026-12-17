import { SHEEP_COLORS, type Direction, type SheepColor, type SheepEntity } from './types';

export interface LevelConfig {
  level: number;
  rows: number;
  cols: number;
  sheep: SheepEntity[];
  basketQueue: SheepColor[];
  tutorialText?: string;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * 检测某个位置在当前在场羊群中是否沿 dir 方向无阻挡
 */
export function isPathClear(
  row: number,
  col: number,
  dir: Direction,
  rows: number,
  cols: number,
  occupied: Set<string>
): boolean {
  let r = row;
  let c = col;
  while (true) {
    if (dir === 'up') r--;
    else if (dir === 'down') r++;
    else if (dir === 'left') c--;
    else c++;

    if (r < 0 || r >= rows || c < 0 || c >= cols) {
      return true;
    }
    if (occupied.has(`${r},${c}`)) {
      return false;
    }
  }
}

export function generateLevel1(): LevelConfig {
  const rows = 3;
  const cols = 4;
  // 奶白6、樱粉3、薄荷绿3 -> 共12只，4个篮子
  const colors: SheepColor[] = shuffle([
    'cream', 'cream', 'cream', 'cream', 'cream', 'cream',
    'sakura', 'sakura', 'sakura',
    'mint', 'mint', 'mint'
  ]);

  const sheep: SheepEntity[] = [];
  let id = 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // 朝向全部向外，保证新手关 100% 无死锁
      let dir: Direction = 'up';
      if (r === 0) dir = 'up';
      else if (r === rows - 1) dir = 'down';
      else if (c < cols / 2) dir = 'left';
      else dir = 'right';

      sheep.push({
        id: id++,
        row: r,
        col: c,
        color: colors.pop()!,
        dir,
        sleeping: false,
        removed: false,
        shakeTimer: 0,
        wakeTimer: 0,
        scaleX: 1,
        scaleY: 1
      });
    }
  }

  const basketQueue: SheepColor[] = ['cream', 'sakura', 'mint', 'cream'];
  return {
    level: 1,
    rows,
    cols,
    sheep,
    basketQueue,
    tutorialText: '点击前方无阻挡的小羊剪毛'
  };
}

/**
 * 第 2 关：6x6 网格，36 只羊，6 种颜色各 6 只（12 个篮子）。
 * 使用剥离逆向生成算法保证 100% 数学可解，同时制造交叉阻挡链与 6 只打瞌睡的羊。
 */
export function generateLevel2(): LevelConfig {
  const rows = 6;
  const cols = 6;

  // 1. 构建可解朝向：按从外到内逐层剥离的顺序分配朝向
  const occupied = new Set<string>();
  const allCells: Array<{ r: number; c: number }> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      occupied.add(`${r},${c}`);
      allCells.push({ r, c });
    }
  }

  const dirsMap = new Map<string, Direction>();
  const allDirs: Direction[] = ['up', 'down', 'left', 'right'];
  const peelOrder: Array<{ r: number; c: number }> = [];

  // 模拟剥离过程：每一步找所有当前至少有一个方向无阻挡的格子，随机挑一个赋予该无阻挡方向并移除
  while (occupied.size > 0) {
    const candidates: Array<{ r: number; c: number; validDirs: Direction[] }> = [];
    for (const key of occupied) {
      const [rStr, cStr] = key.split(',');
      const r = Number(rStr);
      const c = Number(cStr);
      const validDirs = allDirs.filter((d) => isPathClear(r, c, d, rows, cols, occupied));
      if (validDirs.length > 0) {
        candidates.push({ r, c, validDirs });
      }
    }
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    const chosenDir = pick.validDirs[Math.floor(Math.random() * pick.validDirs.length)];
    const key = `${pick.r},${pick.c}`;
    dirsMap.set(key, chosenDir);
    occupied.delete(key);
    peelOrder.push({ r: pick.r, c: pick.c });
  }

  // 2. 颜色分配：6 种颜色各 6 只
  const colorPool: SheepColor[] = [];
  for (const c of SHEEP_COLORS) {
    for (let i = 0; i < 6; i++) colorPool.push(c);
  }
  const shuffledColors = shuffle(colorPool);

  // 3. 刻意错开顶部前2个篮子颜色与最外层（最先可点）小羊颜色
  const basketQueue: SheepColor[] = shuffle([
    'cream', 'sakura', 'mint', 'caramel', 'sky', 'red',
    'cream', 'sakura', 'mint', 'caramel', 'sky', 'red'
  ]);
  const firstTwo = new Set([basketQueue[0], basketQueue[1]]);

  // 把非 firstTwo 的颜色尽量放在最先可剥离的外围位置
  const nonFirstColors = shuffledColors.filter((c) => !firstTwo.has(c));
  const firstColors = shuffledColors.filter((c) => firstTwo.has(c));
  const orderedColors = [...nonFirstColors, ...firstColors];

  const cellColorMap = new Map<string, SheepColor>();
  peelOrder.forEach((cell, idx) => {
    cellColorMap.set(`${cell.r},${cell.c}`, orderedColors[idx]);
  });

  // 4. 挑选 6 只内部小羊作为“打瞌睡的羊”
  const innerCells = shuffle(
    allCells.filter(({ r, c }) => r >= 1 && r <= 4 && c >= 1 && c <= 4)
  ).slice(0, 6);
  const sleepingSet = new Set(innerCells.map(({ r, c }) => `${r},${c}`));

  const sheep: SheepEntity[] = [];
  let id = 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const key = `${r},${c}`;
      sheep.push({
        id: id++,
        row: r,
        col: c,
        color: cellColorMap.get(key)!,
        dir: dirsMap.get(key)!,
        sleeping: sleepingSet.has(key),
        removed: false,
        shakeTimer: 0,
        wakeTimer: 0,
        scaleX: 1,
        scaleY: 1
      });
    }
  }

  return {
    level: 2,
    rows,
    cols,
    sheep,
    basketQueue
  };
}
