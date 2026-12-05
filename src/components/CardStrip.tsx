import { formatBalance, maskCardNumber } from '../storage.ts';
import type { PrestoCard } from '../types.ts';

interface CardStripProps {
  cards: PrestoCard[];
  selectedCardId: string;
  onSelectCard: (cardId: string) => void;
}

export function CardStrip({
  cards,
  selectedCardId,
  onSelectCard,
}: CardStripProps) {
  if (cards.length === 0) return null;

  const totalBalanceCents = cards.every((c) => c.balanceCents !== null)
    ? cards.reduce((acc, c) => acc + (c.balanceCents ?? 0), 0)
    : null;

  return (
    <div className="card-strip" role="group" aria-label="PRESTO cards">
      {cards.length > 1 ? (
        <button
          id="card-filter-all"
          type="button"
          className="card-chip card-chip-compact"
          aria-pressed={selectedCardId === 'all'}
          onClick={() => onSelectCard('all')}
        >
          <div className="card-chip-top">
            <span className="card-chip-name">All Cards</span>
            <span className="card-chip-status">{cards.length}</span>
          </div>
          <div className="card-chip-balance">
            {formatBalance(totalBalanceCents)}
          </div>
          <div className="card-chip-num">Combined</div>
        </button>
      ) : null}

      {cards.map((card, index) => {
        const isSelected = selectedCardId === card.dpan;
        return (
          <button
            key={card.dpan}
            id={`card-filter-${index}`}
            type="button"
            className="card-chip"
            aria-pressed={isSelected}
            onClick={() => onSelectCard(card.dpan)}
          >
            <div className="card-chip-top">
              <span className="card-chip-name">
                {card.nickname || `PRESTO Card ${index + 1}`}
              </span>
              <span className="card-chip-status">{card.status}</span>
            </div>
            <div className="card-chip-balance">
              {formatBalance(card.balanceCents)}
            </div>
            <div className="card-chip-num">
              {maskCardNumber(card.visibleCardNumber)}
            </div>
          </button>
        );
      })}
    </div>
  );
}
