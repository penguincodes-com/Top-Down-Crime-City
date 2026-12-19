import { GameScene3D } from "./GameScene.ts";

export function startGame(parentId = "game-container"): GameScene3D {
  const container = document.getElementById(parentId);
  if (!container) {
    throw new Error(`Missing mount container '#${parentId}'`);
  }
  const game = new GameScene3D(container);
  game.start();
  return game;
}
