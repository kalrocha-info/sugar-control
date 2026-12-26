import { useCallback, useEffect, useState } from 'react';
import { fetchJson, type ClinicalScale, type ScalesResponse } from '../../lib/api';
import { previewBands, validateBounds } from '../../lib/clinical';
import { cn } from '../../lib/utils';

interface SettingsPanelProps {
  /** Chamado depois de qualquer mudança de escala ou importação de base. */
  onDataChanged: () => void;
}

interface EditorState {
  scaleId: number | null; // null = nova escala
  name: string;
  bounds: string[];
}

const buttonClass =
  'px-3 py-1.5 text-sm border border-gray-300 bg-white text-gray-700 font-medium rounded-lg hover:bg-gray-50 disabled:opacity-50';
const primaryButtonClass =
  'px-3 py-1.5 text-sm bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 disabled:opacity-50';

function BandPreview({ scale, bounds }: { scale: ClinicalScale; bounds: number[] }) {
  const bands = previewBands(scale, bounds);
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 text-xs text-gray-600">
      {bands.map((band) => (
        <li key={band.index} className="flex items-center gap-2">
          <span
            className="inline-block w-3 h-3 rounded-sm shrink-0"
            style={{ backgroundColor: band.color }}
          />
          <span>
            {band.label} ({band.severity}): {band.range} mg/dL
          </span>
        </li>
      ))}
    </ul>
  );
}

export function SettingsPanel({ onDataChanged }: SettingsPanelProps) {
  const [scales, setScales] = useState<ClinicalScale[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [backupDir, setBackupDir] = useState<string | null>(null);

  const loadScales = useCallback(async () => {
    try {
      const result = await fetchJson<ScalesResponse>('/scales');
      setScales(result.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar escalas.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchJson<ScalesResponse>('/scales')
      .then((result) => {
        if (!cancelled) setScales(result.data);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Erro ao carregar escalas.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    const electronApi = window.electronAPI;
    if (electronApi?.databaseGetBackupDir) {
      electronApi
        .databaseGetBackupDir()
        .then((result) => setBackupDir(result.dir ?? null))
        .catch(() => setBackupDir(null));
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const runScaleAction = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await loadScales();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operação indisponível.');
    } finally {
      setBusy(false);
    }
  };

  const postScale = (endpoint: string, body: unknown = {}) =>
    fetchJson(endpoint, { method: 'POST', body: JSON.stringify(body) });

  const startCreate = () => {
    const base = scales.find((scale) => scale.kind === 'custom') ?? scales[0];
    setEditor({
      scaleId: null,
      name: '',
      bounds: (base?.bounds ?? [40, 50, 70, 80, 130, 200, 300, 350]).map(String),
    });
  };

  const startEdit = (scale: ClinicalScale) => {
    setEditor({ scaleId: scale.id, name: scale.name, bounds: scale.bounds.map(String) });
  };

  const editorBounds = editor ? editor.bounds.map((value) => Number(value)) : [];
  const editorError = editor
    ? !editor.name.trim()
      ? 'Informe um nome para a escala.'
      : validateBounds(editorBounds)
    : null;
  const editorTemplate = scales[0];

  const saveEditor = async () => {
    if (!editor || editorError) return;
    await runScaleAction(async () => {
      if (editor.scaleId === null) {
        await postScale('/scales', { name: editor.name.trim(), bounds: editorBounds });
      } else {
        await fetchJson(`/scales/${editor.scaleId}`, {
          method: 'PUT',
          body: JSON.stringify({ name: editor.name.trim(), bounds: editorBounds }),
        });
      }
      setEditor(null);
    });
  };

  const runDatabaseAction = async (action: 'backup' | 'export' | 'import') => {
    const electronApi = window.electronAPI;
    if (!electronApi) {
      alert('Importação, exportação e backup estão disponíveis na versão desktop Electron.');
      return;
    }
    try {
      if (action === 'backup') {
        await electronApi.databaseBackupNow();
        alert('Backup criado com sucesso.');
      } else if (action === 'export') {
        const result = await electronApi.databaseExport();
        if (!result.canceled) alert(`Banco exportado para:\n${result.path}`);
      } else {
        const result = await electronApi.databaseImport();
        if (!result.canceled) {
          await loadScales();
          onDataChanged();
          alert('Banco importado com sucesso.');
        }
      }
    } catch (err) {
      alert(`Erro: ${err instanceof Error ? err.message : 'Operação indisponível'}`);
    }
  };

  const configureBackupDir = async () => {
    const electronApi = window.electronAPI;
    if (!electronApi) return;
    const result = await electronApi.databaseSetBackupDir();
    if (!result.canceled && result.dir) {
      setBackupDir(result.dir);
      alert(`Pasta de backup:\n${result.dir}`);
    }
  };

  const generatePdfReport = async (period: 'week' | 'month') => {
    const electronApi = window.electronAPI;
    if (!electronApi) {
      alert('Relatório PDF disponível na versão desktop.');
      return;
    }
    try {
      const result = await electronApi.databaseReportPdf(period);
      if (!result.canceled) alert(`Relatório criado:\n${result.path}`);
    } catch (err) {
      alert(`Erro ao criar relatório: ${err instanceof Error ? err.message : 'Operação indisponível'}`);
    }
  };

  return (
    <div className="space-y-8">
      <section aria-labelledby="settings-scales">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <h3 id="settings-scales" className="text-lg font-semibold text-gray-900">Escalas</h3>
          <button type="button" className={primaryButtonClass} onClick={startCreate} disabled={busy}>
            + Nova escala personalizável
          </button>
        </div>
        <p className="text-sm text-gray-500 mb-4">
          Os rótulos médicos são os mesmos na escala padrão e nas personalizáveis;
          só variam os valores dos intervalos. Só uma escala fica ativa de cada vez.
        </p>
        {error && (
          <p role="alert" className="mb-4 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </p>
        )}
        {loading ? (
          <p className="text-sm text-gray-500">A carregar escalas…</p>
        ) : (
          <ul className="space-y-4">
            {scales.map((scale) => (
              <li key={scale.id} className="border border-gray-200 rounded-xl p-4 bg-white">
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <span className="font-semibold text-gray-900">{scale.name}</span>
                  <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-gray-100 text-gray-700">
                    {scale.kind === 'standard' ? 'Padrão médica (fixa)' : 'Personalizável'}
                  </span>
                  {scale.is_active && (
                    <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-green-100 text-green-800">
                      Ativa
                    </span>
                  )}
                </div>
                <BandPreview scale={scale} bounds={scale.bounds} />
                <div className="flex flex-wrap gap-2 mt-4">
                  {!scale.is_active && (
                    <button
                      type="button"
                      className={primaryButtonClass}
                      disabled={busy}
                      onClick={() => void runScaleAction(() => postScale(`/scales/${scale.id}/activate`))}
                    >
                      Ativar
                    </button>
                  )}
                  {scale.kind === 'custom' && (
                    <button type="button" className={buttonClass} disabled={busy} onClick={() => startEdit(scale)}>
                      Editar
                    </button>
                  )}
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={busy}
                    onClick={() => void runScaleAction(() => postScale(`/scales/${scale.id}/duplicate`))}
                  >
                    Duplicar
                  </button>
                  {scale.kind === 'custom' && (
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Repor os valores base em "${scale.name}"?`)) {
                          void runScaleAction(() => postScale(`/scales/${scale.id}/reset`));
                        }
                      }}
                    >
                      Repor base
                    </button>
                  )}
                  {scale.kind === 'custom' && (
                    <button
                      type="button"
                      className={cn(buttonClass, 'border-red-300 text-red-700 hover:bg-red-50')}
                      disabled={busy || scale.is_active}
                      title={scale.is_active ? 'A escala ativa não pode ser excluída. Ative outra primeiro.' : undefined}
                      onClick={() => {
                        if (confirm(`Excluir a escala "${scale.name}"?`)) {
                          void runScaleAction(() =>
                            fetchJson(`/scales/${scale.id}`, { method: 'DELETE' })
                          );
                        }
                      }}
                    >
                      Excluir
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {editor && editorTemplate && (
          <form
            className="mt-6 border border-blue-200 rounded-xl p-4 bg-blue-50"
            onSubmit={(event) => {
              event.preventDefault();
              void saveEditor();
            }}
          >
            <h4 className="font-semibold text-gray-900 mb-3">
              {editor.scaleId === null ? 'Nova escala personalizável' : 'Editar escala'}
            </h4>
            <label className="block text-sm font-medium text-gray-700 mb-3">
              Nome
              <input
                className="mt-1 w-full max-w-md px-3 py-2 border border-gray-300 rounded-lg bg-white"
                value={editor.name}
                maxLength={80}
                onChange={(event) => setEditor({ ...editor, name: event.target.value })}
              />
            </label>
            <fieldset>
              <legend className="text-sm font-medium text-gray-700 mb-2">
                Limites das faixas (mg/dL, estritamente crescentes)
              </legend>
              <div className="flex flex-wrap gap-2">
                {editor.bounds.map((value, index) => (
                  <label key={index} className="text-xs text-gray-600">
                    Limite {index + 1}
                    <input
                      type="number"
                      min={20}
                      max={600}
                      step={1}
                      className="mt-1 block w-24 px-2 py-2 border border-gray-300 rounded-lg bg-white text-sm"
                      value={value}
                      onChange={(event) => {
                        const bounds = [...editor.bounds];
                        bounds[index] = event.target.value;
                        setEditor({ ...editor, bounds });
                      }}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="mt-4">
              <p className="text-sm font-medium text-gray-700 mb-2">Pré-visualização</p>
              {editorError ? (
                <p role="alert" className="text-sm text-red-700">{editorError}</p>
              ) : (
                <BandPreview scale={editorTemplate} bounds={editorBounds} />
              )}
            </div>
            <div className="flex gap-2 mt-4">
              <button type="submit" className={primaryButtonClass} disabled={busy || Boolean(editorError)}>
                Salvar escala
              </button>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => setEditor(null)}>
                Cancelar
              </button>
            </div>
          </form>
        )}
      </section>

      <section aria-labelledby="settings-backups">
        <h3 id="settings-backups" className="text-lg font-semibold text-gray-900 mb-2">Backups</h3>
        <p className="text-sm text-gray-500 mb-4">
          A base é independente da versão Flet; importar/exportar transfere medições
          e escalas entre as duas. Os 10 backups mais recentes são conservados.
          {backupDir ? <> Pasta atual: <span className="font-mono text-xs">{backupDir}</span></> : null}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} onClick={() => void runDatabaseAction('backup')}>
            Criar backup agora
          </button>
          <button type="button" className={buttonClass} onClick={() => void runDatabaseAction('export')}>
            Exportar base
          </button>
          <button type="button" className={buttonClass} onClick={() => void runDatabaseAction('import')}>
            Importar base
          </button>
          <button type="button" className={buttonClass} onClick={() => void configureBackupDir()}>
            Escolher pasta de backups
          </button>
        </div>
      </section>

      <section aria-labelledby="settings-pdf">
        <h3 id="settings-pdf" className="text-lg font-semibold text-gray-900 mb-2">Relatórios PDF</h3>
        <p className="text-sm text-gray-500 mb-4">
          Semana de segunda a hoje e mês corrente, com comentários classificados
          pela escala ativa, como na versão Flet.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} onClick={() => void generatePdfReport('week')}>
            PDF Semana
          </button>
          <button type="button" className={buttonClass} onClick={() => void generatePdfReport('month')}>
            PDF Mês
          </button>
        </div>
      </section>
    </div>
  );
}
