import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { Camera, Eye, EyeOff, Play, Trash2 } from 'lucide-react';
import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import { samples } from '../convex/lib/samples';
import { learnerKey as readLearnerKey, preparePhoto } from './photo';
import { Worksheet } from './Worksheet';
import { Pipeline } from './Pipeline';
import { TwinCard } from './TwinCard';
import { Radar } from './Radar';

export function App() {
  const [learnerKey] = useState(readLearnerKey);
  const [worksheetId, setWorksheetId] = useState<Id<'worksheets'> | null>(null);
  const [localImage, setLocalImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [judge, setJudge] = useState(
    () => new URLSearchParams(location.search).get('judge') === '1',
  );
  const fileInput = useRef<HTMLInputElement>(null);

  const generateUploadUrl = useMutation(api.worksheets.generateUploadUrl);
  const submit = useMutation(api.worksheets.submit);
  const forget = useMutation(api.worksheets.forget);
  const worksheet = useQuery(
    api.worksheets.get,
    worksheetId ? { learnerKey, worksheetId } : 'skip',
  );
  const traces = useQuery(
    api.worksheets.traces,
    worksheetId ? { learnerKey, worksheetId } : 'skip',
  );
  const twin = useQuery(
    api.worksheets.twin,
    worksheetId ? { learnerKey, worksheetId } : 'skip',
  );
  const radar = useQuery(api.worksheets.radar, { learnerKey });
  const stack = useQuery(api.worksheets.stack, {});

  const send = useCallback(
    async (photo: Blob, sampleId?: string) => {
      setBusy(true);
      setProblem('');
      setWorksheetId(null);
      setLocalImage((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(photo);
      });
      try {
        const url = await generateUploadUrl({ learnerKey });
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': photo.type },
          body: photo,
        });
        if (!response.ok)
          throw new Error('The photo did not upload. Try again.');
        const { storageId } = (await response.json()) as {
          storageId: Id<'_storage'>;
        };
        setWorksheetId(
          await submit({
            learnerKey,
            storageId,
            ...(sampleId ? { sampleId } : {}),
          }),
        );
      } catch (error) {
        const text = error instanceof Error ? error.message : '';
        setProblem(
          /Please upload|enough pages|did not upload/.exec(text)
            ? text.replace(/^.*Uncaught Error: /s, '').split('\n')[0]
            : 'That did not work. Check your connection and try again.',
        );
        setLocalImage(null);
      } finally {
        setBusy(false);
      }
    },
    [generateUploadUrl, submit, learnerKey],
  );

  const runSample = useCallback(
    async (id: string) => {
      const sample = samples.find((s) => s.id === id)!;
      // Sent byte-for-byte, so the server can recognise the bundled page.
      const blob = await (await fetch(sample.image)).blob();
      await send(blob, sample.id);
    },
    [send],
  );

  const judgeDemo = useCallback(() => {
    setJudge(true);
    void runSample('stars');
  }, [runSample]);

  // /?demo=1 starts the Judge Demo with no click at all.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current) return;
    if (new URLSearchParams(location.search).get('demo') === '1') {
      autoStarted.current = true;
      judgeDemo();
    }
  }, [judgeDemo]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      await send(await preparePhoto(file));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Try another photo.');
    }
  };

  const working =
    busy || worksheet?.status === 'queued' || worksheet?.status === 'running';
  const image = worksheet?.imageUrl ?? localImage;
  const analysis =
    worksheet?.status === 'done' ? worksheet.analysis : undefined;
  const started = !!image;

  return (
    <div className={`studio${started ? ' started' : ''}`}>
      <header className="topbar">
        <a className="brand" href="/" aria-label="TutorPen Brain home">
          <img src="/favicon.svg" alt="" width="28" height="28" />
          <span>
            TutorPen <b>Brain</b>
          </span>
        </a>
        <div className="topbar-actions">
          <button
            className="ghost"
            aria-pressed={judge}
            aria-label={judge ? 'Hide judge view' : 'Judge view'}
            onClick={() => setJudge((j) => !j)}
            title="Show or hide how the Brain worked"
          >
            {judge ? <EyeOff size={16} /> : <Eye size={16} />}
            <span>{judge ? 'Hide judge view' : 'Judge view'}</span>
          </button>
          <button className="primary" onClick={judgeDemo} disabled={working}>
            <Play size={16} />
            <span>Judge Demo</span>
          </button>
        </div>
      </header>

      <aside className="rail" aria-label="Pages">
        <h2>Try a page</h2>
        <ul className="samples">
          {samples.map((s) => (
            <li key={s.id}>
              <button
                className="sample"
                onClick={() => void runSample(s.id)}
                disabled={working}
                aria-current={worksheet?.sampleId === s.id ? 'true' : undefined}
              >
                <img src={s.image} alt="" loading="lazy" />
                <span>
                  <b>{s.title}</b>
                  <small>{s.blurb}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <button
          className="upload"
          onClick={() => fileInput.current?.click()}
          disabled={working}
        >
          <Camera size={18} />
          <span>Upload your own working</span>
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          data-testid="file"
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <p className="fine">
          Practice pages only, never a test in progress. Photos are deleted
          within a day. Leave names and faces out of the picture.
        </p>
        <button
          className="ghost small"
          onClick={() => {
            void forget({ learnerKey });
            setWorksheetId(null);
            setLocalImage(null);
          }}
        >
          <Trash2 size={14} />
          <span>Delete my pages and memory</span>
        </button>
      </aside>

      <main className="desk">
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        {image ? (
          <Worksheet
            image={image}
            working={working}
            analysis={analysis}
            failure={
              worksheet?.status === 'failed' ? worksheet.error : undefined
            }
            judge={judge}
          />
        ) : (
          <section className="welcome">
            <p className="eyebrow">Singapore primary maths · practice pages</p>
            <h1>A little clarity, right on your working.</h1>
            <p className="lede">
              Snap a page. TutorPen Brain reads every line, checks every number
              with a real maths engine, and asks <em>one</em> good question
              where the thinking slipped. Then it writes a fresh try with a
              proven answer key.
            </p>
            <div className="welcome-actions">
              <button className="primary big" onClick={judgeDemo}>
                <Play size={18} />
                <span>Run the Judge Demo</span>
              </button>
              <button
                className="secondary big"
                onClick={() => fileInput.current?.click()}
              >
                <Camera size={18} />
                <span>Upload working</span>
              </button>
            </div>
            <p className="fine">
              No sign-up. One click runs a fictional page end to end.
            </p>
          </section>
        )}
      </main>

      <aside className="side" aria-label="Tutor">
        {started && (
          <Pipeline
            traces={traces ?? []}
            working={working}
            judge={judge}
            analysis={analysis}
            stack={stack}
          />
        )}
        {started && twin && (
          <TwinCard
            key={twin._id}
            twin={twin}
            learnerKey={learnerKey}
            misconception={analysis?.misconception ?? 'none'}
            grounding={analysis?.grounding}
            judge={judge}
          />
        )}
        <Radar rows={radar ?? []} />
      </aside>
    </div>
  );
}
