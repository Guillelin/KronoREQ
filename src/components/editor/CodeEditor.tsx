import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import { useUiStore } from '../../store/useUiStore';

// Monaco local (sin CDN): la app debe funcionar sin internet.
self.MonacoEnvironment = { getWorker: (_id, label) => (label === 'json' ? new JsonWorker() : new EditorWorker()) };
loader.config({ monaco });

export type EditorLanguage = 'json' | 'xml' | 'graphql' | 'javascript' | 'protobuf' | 'plaintext';

interface Props {
  value: string;
  onChange?: (value: string) => void;
  language: EditorLanguage;
  readOnly?: boolean;
  height?: string | number;
  ariaLabel: string;
}

export function CodeEditor({ value, onChange, language, readOnly = false, height = '100%', ariaLabel }: Props) {
  const highContrast = useUiStore((s) => s.highContrast);
  const light = useUiStore((s) => s.theme === 'light');
  return (
    <div className="h-full min-h-0 overflow-hidden rounded-md border border-border" style={{ height }}>
      <Editor
        value={value}
        language={language}
        theme={highContrast ? 'hc-black' : light ? 'vs' : 'vs-dark'}
        onChange={(v) => onChange?.(v ?? '')}
        options={{
          readOnly,
          ariaLabel,
          minimap: { enabled: false },
          fontSize: 13,
          scrollBeyondLastLine: false,
          wordWrap: 'on',
          tabSize: 2,
          automaticLayout: true,
          accessibilitySupport: 'auto',
        }}
      />
    </div>
  );
}
