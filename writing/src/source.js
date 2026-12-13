import { basicSetup } from 'codemirror'
import { EditorView, keymap } from '@codemirror/view'
import { Compartment } from '@codemirror/state'
import { indentWithTab } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { oneDark } from '@codemirror/theme-one-dark'
import { openSearchPanel } from '@codemirror/search'
export function source(parent, doc, changed, dark) {
  const theme = new Compartment()
  const view = new EditorView({
    parent,
    doc,
    extensions: [
      basicSetup,
      markdown(),
      EditorView.lineWrapping,
      keymap.of([indentWithTab]),
      theme.of(dark ? oneDark : []),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) changed()
      }),
    ],
  })
  return {
    text: () => view.state.doc.toString(),
    find: () => openSearchPanel(view),
    insert: (s) => {
      view.dispatch(view.state.replaceSelection(s))
      view.focus()
    },
    theme: (dark) => view.dispatch({ effects: theme.reconfigure(dark ? oneDark : []) }),
    destroy: () => view.destroy(),
  }
}
