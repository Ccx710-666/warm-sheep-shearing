import { WebPlatformAdapter } from './platform/WebPlatformAdapter';
import { WarmSheepGame } from './game/WarmSheepGame';

async function bootstrap(): Promise<void> {
  const platform = new WebPlatformAdapter('gameCanvas');
  const game = new WarmSheepGame(platform);
  await game.init();
}

void bootstrap();
