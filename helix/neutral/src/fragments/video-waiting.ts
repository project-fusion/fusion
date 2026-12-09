import { fn, mix, native, token, web } from '../style.js'
import { fragment } from '../table.js'

/**
 * Video's messages over the picture while it waits for data and once it
 * fails, in the middle of the picture, the loading one with a ring that
 * turns, and holds still where the reader asked for less motion. The web draws
 * the ring on the message, and a phone in a box of its own. Video's table
 * takes them in where they stand in its cascade, and declares `video-spin`.
 */
export default fragment(
  'video-waiting',
  { own: { videoSpin: null }, parts: ['failure', 'loading', 'loading-ring'] },
  ({ on, own, rule }) => [
    on(
      ['loading', 'failure'],
      [
        rule({
          alignItems: 'center',
          backgroundColor: mix(token('color-surface-media'), 72, 'transparent'),
          borderRadius: token('radii-md'),
          color: token('color-foreground-media'),
          display: 'flex',
          fontFamily: token('font-sans'),
          fontSize: token('text-sm'),
          gap: token('space-xs'),
          padding: [token('space-xs'), token('space-sm')],
          position: 'absolute',
        }),
        /* **As wide as the words, up to most of the picture**, as a caption
           is. Placed at the middle and moved back by half itself, the box
           could take only the half past the middle, so at 390 "This video
           could not be played" broke onto two lines. */
        web([
          rule({
            inlineSize: 'max-content',
            insetBlockStart: '50%',
            insetInlineStart: '50%',
            maxInlineSize: fn('min', '80%', '36rem'),
            translate: ['-50%', '-50%'],
          }),
        ]),
        native([rule({ flexDirection: 'row' })]),
      ],
    ),
    /* The ring that turns, on the message, still where the reader asked for less motion. */
    on({ before: 'loading' }, [
      web([
        rule({
          animation: ['video-spin', own.videoSpin, 'linear', 'infinite'],
          blockSize: token('size-icon-tight'),
          border: [
            token('border-thick'),
            'solid',
            mix(token('color-foreground-media'), 30, 'transparent'),
          ],
          borderBlockStartColor: token('color-foreground-media'),
          borderRadius: token('radii-full'),
          content: '""',
          flex: [0, 0, 'auto'],
          inlineSize: token('size-icon-tight'),
        }),
        rule({ reducedMotion: true }, { animation: 'none' }),
      ]),
    ]),
    on('loading-ring', [
      native([
        rule({
          animation: ['video-spin', own.videoSpin, 'linear', 'infinite'],
          blockSize: token('size-icon-tight'),
          borderColor: mix(token('color-foreground-media'), 30, 'transparent'),
          borderStyle: 'solid',
          borderBlockStartColor: token('color-foreground-media'),
          borderWidth: token('border-thick'),
          borderRadius: token('radii-full'),
          inlineSize: token('size-icon-tight'),
        }),
        rule({ reducedMotion: true }, { animation: 'none' }),
      ]),
    ]),
  ],
)
