/*
 * Motion's animation, gesture, drag and layout features. They load in their own
 * chunk after the first paint (see LazyMotion in App.tsx); until then the `m`
 * components render as plain elements, already in their final state.
 */
export { domMax as default } from 'motion/react'
