import './style.css';
import { Game } from './game/Game';

const root = document.querySelector<HTMLElement>('#app');

if (!root) {
  throw new Error('Не найден корневой элемент игры');
}

try {
  const game = new Game(root);
  game.start();
  import.meta.hot?.dispose(() => game.dispose());
} catch (error) {
  console.error(error);
  root.querySelector<HTMLElement>('#menu-screen')!.hidden = true;
  root.querySelector<HTMLElement>('#fatal-error')!.hidden = false;
}

root.querySelector<HTMLButtonElement>('#reload-button')?.addEventListener('click', () => {
  window.location.reload();
});
