/**
 * «ПОЛУЧИТЕ / УЙДЁТ / ОСТАНЕТСЯ» — одна запись на вкладку перезапуска и окно вопроса (bigplan 73). Списки собирает
 * core/systems/restartSummary.ts; здесь только вид, поэтому окно вопроса не тянет за собой игровой стор.
 */
import type { ReactNode } from 'react';
import type { OutcomeBlock } from '../../core/systems/restartSummary';

const TONE = { gain: 'text-info', lose: 'text-danger', keep: 'text-accent' } as const;

function Block({ tone, title, children, className = '' }: { tone: OutcomeBlock['tone']; title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 ${className}`}>
      <h4 className={`mb-1 text-[0.75rem] font-bold ${TONE[tone]}`}>{title}</h4>
      {children}
    </section>
  );
}

/** `gain` — своё содержимое первого блока: на вкладке престижа там таблица источников, а не список. */
export function OutcomeBlocks({
  blocks,
  gain,
  className = '',
}: {
  blocks: readonly OutcomeBlock[];
  gain?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`grid grid-cols-[repeat(auto-fit,minmax(min(100%,10.5rem),1fr))] gap-3 ${className}`}>
      {blocks.map(({ tone, title, items }) => (
        // «Получите» — во всю ширину: ради него сюда и пришли.
        <Block key={tone} tone={tone} title={title} className={tone === 'gain' ? 'col-span-full' : ''}>
          {tone === 'gain' && gain ? (
            gain
          ) : (
            <ul className="list-disc space-y-1 pl-3.5 text-[0.75rem] leading-snug text-content-secondary marker:text-content-faint">
              {items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </Block>
      ))}
    </div>
  );
}
