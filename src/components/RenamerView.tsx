import { useEffect, useRef, useState } from 'react';
import { Download, FileUp, Trash2 } from 'lucide-react';
import {
  NAMING_STYLE_OPTIONS,
  formatBytes,
  formatRenamedFilename,
  isValidPdfFileName,
} from '../lib/rename.ts';
import type { BotStatusResponse, NamingStyle } from '../types.ts';

interface PreparedPdf {
  id: string;
  originalName: string;
  renamedName: string;
  sizeBytes: number;
  downloadUrl: string;
  durationMs: number;
}

interface RenamerViewProps {
  status: BotStatusResponse;
  onLogConversion: (payload: {
    originalName: string;
    customCaption?: string;
    style: NamingStyle;
    fileSizeBytes: number;
    durationMs: number;
  }) => Promise<void>;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

export function RenamerView({ status, onLogConversion, onNotify }: RenamerViewProps) {
  const [selectedStyle, setSelectedStyle] = useState<NamingStyle>(status.settings.defaultStyle);
  const [customCaption, setCustomCaption] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [items, setItems] = useState<PreparedPdf[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<PreparedPdf[]>([]);
  itemsRef.current = items;

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.downloadUrl);
      }
    };
  }, []);

  const processFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;

    const added: PreparedPdf[] = [];
    let skipped = 0;

    for (const file of Array.from(fileList)) {
      if (!isValidPdfFileName(file.name, file.type)) {
        skipped += 1;
        continue;
      }

      const start = performance.now();
      const renamedName = formatRenamedFilename(
        file.name,
        selectedStyle,
        customCaption || undefined,
        status.settings.prefix
      );
      const downloadUrl = URL.createObjectURL(file);
      const durationMs = Math.max(1, Math.round(performance.now() - start));

      added.push({
        id: crypto.randomUUID(),
        originalName: file.name,
        renamedName,
        sizeBytes: file.size,
        downloadUrl,
        durationMs,
      });

      void onLogConversion({
        originalName: file.name,
        customCaption: customCaption || undefined,
        style: selectedStyle,
        fileSizeBytes: file.size,
        durationMs,
      });
    }

    if (added.length > 0) {
      setItems((prev) => [...added, ...prev]);
      onNotify(
        added.length === 1
          ? `Ready: ${added[0].renamedName}`
          : `${added.length} PDFs renamed and ready to download.`
      );
    }

    if (skipped > 0) {
      onNotify(`Skipped ${skipped} non-PDF file(s). Please select .pdf files only.`, 'error');
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const triggerDownload = (item: PreparedPdf) => {
    const link = document.createElement('a');
    link.href = item.downloadUrl;
    link.download = item.renamedName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const clearList = () => {
    for (const item of items) {
      URL.revokeObjectURL(item.downloadUrl);
    }
    setItems([]);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Instant PDF Renamer · ፈጣን የPDF ስም መቀየሪያ
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Drop one or more PDF files to rename them instantly right inside your browser with zero
            upload delay. Uses the exact same rules as your Telegram bot.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-600">Naming style</span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
              {NAMING_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedStyle(opt.id)}
                  className={`py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap truncate cursor-pointer ${
                    selectedStyle === opt.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.id === 'space'
                    ? 'Space'
                    : opt.id === 'snake'
                      ? 'snake_case'
                      : 'Prefix_Orig'}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-600">
              Custom name (optional, for single PDF)
            </span>
            <input
              type="text"
              value={customCaption}
              onChange={(e) => setCustomCaption(e.target.value)}
              placeholder="e.g. Abebe Bikila"
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white"
            />
          </label>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            processFiles(e.dataTransfer.files);
          }}
          className={`border-2 border-dashed rounded-xl px-6 py-12 text-center transition-colors ${
            dragActive ? 'border-teal-600 bg-teal-50/50' : 'border-slate-300 bg-slate-50/60'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            onChange={(e) => processFiles(e.target.files)}
            className="hidden"
          />
          <FileUp className="w-8 h-8 text-teal-700 mx-auto" />
          <p className="mt-3 text-sm font-semibold text-slate-900">
            Drop PDF files here, or browse from your device
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Example: <span className="font-mono">Simbo Takilu Tadasa.pdf</span> →{' '}
            <span className="font-mono text-teal-800">
              {formatRenamedFilename(
                'Simbo Takilu Tadasa.pdf',
                selectedStyle,
                customCaption || undefined,
                status.settings.prefix
              )}
            </span>
          </p>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-5 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
          >
            Choose PDF files
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">
            Ready to download ({items.length})
          </h3>
          {items.length > 0 ? (
            <div className="flex items-center gap-3">
              {items.length > 1 ? (
                <button
                  type="button"
                  onClick={() => items.forEach((item) => triggerDownload(item))}
                  className="text-xs font-semibold text-teal-700 hover:text-teal-800 whitespace-nowrap cursor-pointer"
                >
                  Download all
                </button>
              ) : null}
              <button
                type="button"
                onClick={clearList}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700 whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          ) : null}
        </div>

        {items.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-slate-500">
            Renamed PDFs will appear here for one-click download.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4"
              >
                <div className="min-w-0">
                  <p className="font-mono text-sm font-semibold text-slate-900 truncate">
                    {item.renamedName}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums truncate">
                    {item.originalName} · {formatBytes(item.sizeBytes)} · {item.durationMs} ms
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => triggerDownload(item)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
