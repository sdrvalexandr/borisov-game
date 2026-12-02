import { TASKS } from './content';
import type { RunProgress } from './types';

export function report(author: string, p: RunProgress, reason: string): string {
  const lines = [
    `Объяснительная. От кого: ${author}. За время погони пройдено ${Math.floor(p.distance)} м.`,
    `Задач выполнено: ${p.completedTasks}. Провалено: ${p.failedTasks}.`,
  ];
  if (p.delegated) {
    lines.push(`Передано Самсонову: ${p.delegated}. Последнее поручение — «${TASKS[p.lastDelegated!]?.title ?? 'Задача'}».`);
  }
  if (p.selfDelegated) lines.push('Самсонов делегировал себе. О выполнении доложил лично.');
  if (p.coinCount) lines.push(`Монет в кассе отдела: ${p.coinCount}.`);
  lines.push(`Причина задержания — «${reason}».`);
  return lines.join(' ');
}
