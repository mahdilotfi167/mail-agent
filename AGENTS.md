# UI agent rules

- Read `DESIGN.md` §6.1a before writing or changing any UI.
- Import controls from `apps/desktop/ui/src/components/ui/`; never use native form widgets (`<select>`, `<datalist>`, `type="number|radio|checkbox|range|date"`), hand-made `aria-pressed` groups or hand-made chip close buttons in feature code. Do not add `border`, `rounded`, `h-*` or `bg-*` to a control to change its look; layout classes only.
- Buttons, chips and segments never wrap. Wrap whole controls with `ButtonRow` or truncate labels with a `title`. Form buttons use `size="sm"` inside cards and settings rows.
- Put new controls and every state in `components/dev/gallery.tsx`; controls use role tokens and logical properties only.
- Run `npm run lint:tokens --workspace apps/desktop/ui`, `npm run typecheck --workspace apps/desktop/ui` and `npm test --workspace apps/desktop/ui` before finishing.
