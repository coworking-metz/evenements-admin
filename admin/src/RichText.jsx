import { Markdown } from '@tiptap/markdown'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'

// Éditeur visuel dont la sortie est du Markdown : c'est ce que l'appli mobile sait afficher
// (gras, italique, listes, liens). Pas de titres, citations, code ni images : ils ne s'afficheraient pas.
export default function RichText({ value, onChange }) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: false, blockquote: false, code: false, codeBlock: false, horizontalRule: false, strike: false, underline: false, link: { openOnClick: false, autolink: true, defaultProtocol: 'https' } }),
      Markdown,
    ],
    content: value ?? '',
    contentType: 'markdown',
    onUpdate: ({ editor: e }) => onChange(e.getMarkdown()),
  })
  if (!editor) return null

  const setLink = () => {
    const href = window.prompt('Adresse du lien', editor.getAttributes('link').href ?? 'https://')
    if (href === null) return
    if (href === '') editor.chain().focus().extendMarkRange('link').unsetLink().run()
    else editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
  }
  const Btn = ({ label, title, active, run }) => (
    <button type="button" className={active ? 'on' : ''} title={title} aria-label={title} aria-pressed={!!active} onMouseDown={(e) => e.preventDefault()} onClick={run}>{label}</button>
  )

  return (
    <div className="richtext">
      <div className="rt-bar">
        <Btn label={<b>G</b>} title="Gras" active={editor.isActive('bold')} run={() => editor.chain().focus().toggleBold().run()} />
        <Btn label={<i>I</i>} title="Italique" active={editor.isActive('italic')} run={() => editor.chain().focus().toggleItalic().run()} />
        <Btn label="• Liste" title="Liste à puces" active={editor.isActive('bulletList')} run={() => editor.chain().focus().toggleBulletList().run()} />
        <Btn label="1. Liste" title="Liste numérotée" active={editor.isActive('orderedList')} run={() => editor.chain().focus().toggleOrderedList().run()} />
        <Btn label="🔗 Lien" title="Insérer un lien" active={editor.isActive('link')} run={setLink} />
      </div>
      <EditorContent editor={editor} />
    </div>
  )
}
