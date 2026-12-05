import React, { useState, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { rotationShowsBackFace } from '../types';
import type { MtgCardDisplayData } from '../types';

export interface MtgCardMenuItem {
  label: string;
  action: () => void;
}

export interface MtgCardProps {
  card: MtgCardDisplayData;
  cardText?: string;
  className?: string;
  style?: React.CSSProperties;
  /** Style override for the rotation arrow widget. Set `display: 'none'` to hide it. */
  rotateWidgetStyle?: React.CSSProperties;
  /**
   * Controlled rotation state: an index into `card.rotations` (wrapped into
   * range). When set, the component no longer keeps its own — the host owns
   * it and updates it from `onRotationChange`. Leave undefined for the default
   * self-managed behavior.
   */
  rotationIndex?: number;
  /** Starting rotation state when uncontrolled. Defaults to 0. */
  defaultRotationIndex?: number;
  /**
   * Called with the next rotation index whenever the user rotates the card
   * (widget or card click), controlled or not — e.g. to keep a separate
   * enlarged preview of the same card in step.
   */
  onRotationChange?: (rotationIndex: number) => void;
  /**
   * Whether clicking the card itself rotates it. Defaults to true. Set false
   * when a card click already means something to the host (select, drag,
   * play) — the arrow widget then becomes the only way to rotate.
   */
  rotateOnClick?: boolean;
  /** Hide built-in context menu items by id. Pass `'all'` to hide all built-in items. */
  hideMenuItems?: string[] | 'all';
  /** Additional context menu items appended after the built-in ones. */
  extraMenuItems?: MtgCardMenuItem[];
}

interface ContextMenuItem {
  id?: string;
  label: string;
  action: () => void;
}

function RotateWidget({ spinKey, style }: { spinKey: number; style?: React.CSSProperties }) {
  const [hovered, setHovered] = useState(false);

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        ...style,
        transform: hovered ? 'scale(1.15)' : 'scale(1)',
        opacity: hovered ? 1 : 0.8,
        transition: 'transform 0.15s ease, opacity 0.15s ease',
      }}
    >
      <svg
        key={spinKey}
        viewBox="0 0 24 24"
        width="100%"
        height="100%"
        style={spinKey > 0 ? { animation: 'mtg-crucible-spin 0.4s ease-in-out' } : undefined}
      >
        <circle cx="12" cy="12" r="11" fill={hovered ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.85)'} stroke="rgba(0,0,0,0.15)" strokeWidth="0.5" />
        <path
          d="M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 8 8h-2a6 6 0 1 1-1.76-4.24L14 10h6V4l-2.35 2.35z"
          fill={hovered ? '#333' : '#555'}
        />
      </svg>
    </div>
  );
}

// Inject keyframes once
let keyframesInjected = false;
function ensureKeyframes() {
  if (keyframesInjected || typeof document === 'undefined') return;
  const sheet = document.createElement('style');
  sheet.textContent = '@keyframes mtg-crucible-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }';
  document.head.appendChild(sheet);
  keyframesInjected = true;
}

export function MtgCard({
  card,
  cardText,
  className,
  style,
  rotateWidgetStyle,
  rotationIndex: controlledIndex,
  defaultRotationIndex = 0,
  onRotationChange,
  rotateOnClick = true,
  hideMenuItems,
  extraMenuItems,
}: MtgCardProps) {
  const [internalIndex, setInternalIndex] = useState(defaultRotationIndex);
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [widgetSpin, setWidgetSpin] = useState(0);

  useEffect(ensureKeyframes, []);

  const rotations = card.rotations ?? [];
  const hasMultipleStates = rotations.length > 1;
  const isControlled = controlledIndex !== undefined;
  // Wrapped into range, so a host can count clicks without knowing how many
  // states a card has, and a card swapped for one with fewer states stays valid.
  const rawIndex = isControlled ? controlledIndex : internalIndex;
  const rotationIndex = rotations.length
    ? ((Math.trunc(rawIndex) % rotations.length) + rotations.length) % rotations.length
    : 0;
  const currentRotation = rotations[rotationIndex] ?? { x: 0, y: 0, z: 0 };
  const showingFront = !card.backFaceImageUrl || !rotationShowsBackFace(currentRotation);

  const rotate = useCallback(() => {
    if (!hasMultipleStates) return;
    const next = (rotationIndex + 1) % rotations.length;
    if (!isControlled) setInternalIndex(next);
    onRotationChange?.(next);
    setWidgetSpin(s => s + 1);
  }, [hasMultipleStates, rotations.length, rotationIndex, isControlled, onRotationChange]);

  // Card viewport: rotate but let the click bubble — so a parent <Link> can
  // still treat a card click as navigation.
  const handleViewportClick = useCallback(() => {
    if (rotateOnClick) rotate();
  }, [rotate, rotateOnClick]);

  // Rotate widget: rotate + consume the click, so it never falls through to a
  // parent <Link>. The widget exists specifically for in-place rotation.
  const handleWidgetClick = useCallback((e: React.MouseEvent) => {
    if (!hasMultipleStates) return;
    e.preventDefault();
    e.stopPropagation();
    rotate();
  }, [hasMultipleStates, rotate]);

  // Close context menu on click outside or escape. pointerdown, not mousedown:
  // mousedown is a compatibility event, so a host whose drag surfaces call
  // preventDefault() on pointerdown (standard for pointer-events apps) would
  // suppress it and the menu could never be dismissed. pointerdown always
  // fires — preventDefault doesn't cancel it, only its mouse-event shadows.
  useEffect(() => {
    if (!menuPos) return;
    const handleClose = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      setMenuPos(null);
    };
    document.addEventListener('pointerdown', handleClose);
    document.addEventListener('keydown', handleClose);
    return () => {
      document.removeEventListener('pointerdown', handleClose);
      document.removeEventListener('keydown', handleClose);
    };
  }, [menuPos]);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    if (hideMenuItems === 'all' && !extraMenuItems?.length) return;
    e.preventDefault();
    setMenuPos({ x: e.clientX, y: e.clientY });
  }, [hideMenuItems, extraMenuItems]);

  const copyText = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
    setMenuPos(null);
  }, []);

  const copyImage = useCallback(async () => {
    setMenuPos(null);
    const src = showingFront ? card.frontFaceImageUrl : card.backFaceImageUrl;
    if (!src) return;
    try {
      // Clipboard API requires image/png — convert via canvas if needed
      const img = new Image();
      img.src = src;
      await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d')!.drawImage(img, 0, 0);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(b => b ? resolve(b) : reject(new Error('toBlob failed')), 'image/png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    } catch {
      // Fallback: some browsers don't support clipboard.write for images
    }
  }, [showingFront, card.frontFaceImageUrl, card.backFaceImageUrl]);

  const downloadImage = useCallback(() => {
    setMenuPos(null);
    const slugify = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const download = (src: string, name: string) => {
      // Name the file after the image's real format (from the data URL's MIME
      // type, or a plain URL's extension) so WebP bytes aren't saved as .png.
      const type = (
        src.match(/^data:image\/([a-z0-9.+-]+)/i)?.[1]
        ?? src.match(/\.(png|jpe?g|webp)(?:[?#]|$)/i)?.[1]
        ?? 'png'
      ).toLowerCase();
      const ext = type === 'jpeg' ? 'jpg' : type;
      const a = document.createElement('a');
      a.href = src;
      a.download = `${slugify(name)}.${ext}`;
      a.click();
    };
    // For single-image multi-face cards (split, fuse, aftermath, adventure):
    // linkedCard exists (backFaceName) but is rendered into one image (no backFaceImageUrl).
    // Use a combined "front--back" filename.
    const isSingleImageMultiFace = !card.backFaceImageUrl && !!card.backFaceName;
    const frontName = isSingleImageMultiFace ? `${card.name}--${card.backFaceName}` : card.name;
    download(card.frontFaceImageUrl, frontName);
    if (card.backFaceImageUrl && card.backFaceName) {
      download(card.backFaceImageUrl, card.backFaceName);
    }
  }, [card.frontFaceImageUrl, card.backFaceImageUrl, card.name, card.backFaceName]);

  const copyImageUrl = useCallback(() => {
    const src = showingFront ? card.frontFaceImageUrl : card.backFaceImageUrl;
    if (src) navigator.clipboard.writeText(src);
    setMenuPos(null);
  }, [showingFront, card.frontFaceImageUrl, card.backFaceImageUrl]);

  const hideAll = hideMenuItems === 'all';
  const hiddenSet = !hideAll && hideMenuItems ? new Set(hideMenuItems) : null;
  // Copy items appear only when their payload was provided — display data
  // built outside toDisplayCard may legitimately omit the text fields.
  const copyItem = (id: string, label: string, text: string | undefined): ContextMenuItem[] =>
    text ? [{ id, label, action: () => copyText(text) }] : [];
  const builtinItems: ContextMenuItem[] = [
    { id: 'download', label: 'Download Image', action: downloadImage },
    { id: 'copy-image', label: 'Copy Card Image', action: copyImage },
    { id: 'copy-image-url', label: 'Copy Image URL', action: copyImageUrl },
    ...copyItem('copy-scryfall-text', 'Copy Scryfall Text', card.scryfallText),
    ...copyItem('copy-crucible-text', 'Copy Crucible Text', card.crucibleText),
    ...copyItem('copy-scryfall-json', 'Copy Scryfall JSON', card.scryfallJson),
    ...copyItem('copy-card-json', 'Copy Card Data JSON', card.scryfallJson),
  ];
  const menuItems: ContextMenuItem[] = [
    ...(hideAll ? [] : builtinItems.filter(item => !hiddenSet || !hiddenSet.has(item.id!))),
    ...(extraMenuItems ?? []),
  ];

  const transforms: string[] = [];
  if (currentRotation.x) transforms.push(`rotateX(${currentRotation.x}deg)`);
  if (currentRotation.y) transforms.push(`rotateY(${currentRotation.y}deg)`);
  if (currentRotation.z) transforms.push(`rotateZ(${currentRotation.z}deg)`);
  const cardTransform = transforms.join(' ') || 'none';

  const aspectRatio = '5 / 7';

  const faceStyle: React.CSSProperties = {
    position: 'absolute',
    width: '100%',
    height: '100%',
    backfaceVisibility: card.backFaceImageUrl ? 'hidden' : 'visible',
    // Themeable without !important wars: hosts set the CSS custom properties
    // on any ancestor (e.g. `--mtg-card-radius: 6px` for small table cards).
    borderRadius: 'var(--mtg-card-radius, 16px)',
    boxShadow: 'var(--mtg-card-face-shadow, 0 0 0 1px #555)',
  };

  return (
    <div
      className={className ? `mtg-card ${className}` : 'mtg-card'}
      style={{
        display: 'inline-block',
        position: 'relative',
        ...style,
      }}
    >
      {/* Searchable text overlay — transparent but highlightable with Ctrl+F */}
      {cardText && (
        <span
          className="mtg-card-text"
          style={{
            position: 'absolute',
            inset: 0,
            padding: '8%',
            color: 'transparent',
            fontSize: 14,
            lineHeight: 1.3,
            overflow: 'hidden',
            wordBreak: 'break-word',
            whiteSpace: 'pre-wrap',
            zIndex: 1,
            pointerEvents: 'none',
          }}
        >
          {cardText}
        </span>
      )}

      <div
        className="mtg-card-viewport"
        style={{
          perspective: '1000px',
          cursor: hasMultipleStates && rotateOnClick ? 'pointer' : 'default',
          height: '100%',
          aspectRatio,
        }}
        onClick={handleViewportClick}
        onContextMenu={handleContextMenu}
      >
        <div
          className="mtg-card-transform"
          style={{
            width: '100%',
            height: '100%',
            position: 'relative',
            transformStyle: 'preserve-3d',
            transform: cardTransform,
            transition: 'transform 0.5s ease-in-out',
          }}
        >
          <img
            className="mtg-card-face mtg-card-front"
            src={card.frontFaceImageUrl}
            alt={card.name}
            draggable={false}
            style={{ ...faceStyle }}
          />
          {card.backFaceImageUrl && (
            <img
              className="mtg-card-face mtg-card-back"
              src={card.backFaceImageUrl}
              alt={card.name}
              draggable={false}
              style={{ ...faceStyle, transform: 'rotateY(180deg)' }}
            />
          )}
        </div>
      </div>

      {/* Rotation arrow widget */}
      {hasMultipleStates && (
        <div
          className="mtg-card-rotate"
          style={{
            position: 'absolute',
            top: '45%',
            right: '4%',
            width: '12%',
            height: '12%',
            cursor: 'pointer',
            pointerEvents: 'auto',
            filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.4))',
            zIndex: 2,
            ...rotateWidgetStyle,
          }}
          onClick={handleWidgetClick}
        >
          <RotateWidget spinKey={widgetSpin} style={{ width: '100%', height: '100%' }} />
        </div>
      )}

      {/* Custom context menu — portalled to document.body to escape ancestor CSS transforms */}
      {menuPos && createPortal(
        <div
          className="mtg-card-menu"
          style={{
            position: 'fixed',
            left: menuPos.x,
            top: menuPos.y,
            zIndex: 10000,
            background: '#2a2a2a',
            border: '1px solid #444',
            borderRadius: 6,
            padding: '4px 0',
            boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
            minWidth: 180,
            fontFamily: 'system-ui, -apple-system, sans-serif',
            fontSize: 13,
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {menuItems.map((item) => (
            <div
              key={item.label}
              // Close unconditionally: built-in actions close via their own
              // setMenuPos(null), but extraMenuItems used to leave the menu
              // hanging open after their action ran.
              onClick={(e) => { e.stopPropagation(); e.preventDefault(); item.action(); setMenuPos(null); }}
              style={{
                padding: '6px 14px',
                cursor: 'pointer',
                color: '#e0e0e0',
                transition: 'background 0.1s',
              }}
              onMouseEnter={(e) => { (e.target as HTMLElement).style.background = '#3a3a5a'; }}
              onMouseLeave={(e) => { (e.target as HTMLElement).style.background = 'transparent'; }}
            >
              {item.label}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
