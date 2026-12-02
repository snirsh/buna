import { ArrowRight, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { wordEntryId } from "./enrichment.ts";
import { EnrichmentPanel, useEnrichment } from "./EnrichmentPanel.tsx";
import { dateLabel, TODAY, type Word } from "./model.ts";
import { hebrewText } from "./hebrew.ts";
import {
  TOPIC_GROUPS,
  topicCoverage,
  topicSphere,
  wordsInTopic,
  weakestTopic,
  type TopicAssignment,
  type TopicCoverage,
  type TopicGroupId,
  type TopicId,
} from "./topics.ts";

export type TopicLoad =
  | { kind: "loading" }
  | { kind: "ready"; assignments: TopicAssignment[] }
  | { kind: "failed"; message: string };

const count = (value: number) => value.toLocaleString("en-US");

function hebrewLang(label: string) {
  return hebrewText.test(label) ? "he" : undefined;
}

/** Hebrew name, then the English and Romanian names, each in its own direction. */
function TopicNames({ id, heading = false }: { id: TopicId; heading?: boolean }) {
  const sphere = topicSphere(id);
  const Outer = heading ? "div" : "span";
  const Hebrew = heading ? "h1" : "span";
  return (
    <Outer className="topic-names">
      <Hebrew className="topic-hebrew" lang="he" dir="rtl">
        {sphere.he}
      </Hebrew>
      <span className="topic-english" lang="en" dir="ltr">
        {sphere.en}
      </span>
      <span className="topic-romanian" lang="ro" dir="ltr">
        {sphere.ro}
      </span>
    </Outer>
  );
}

function Meter({
  known,
  learning,
  fresh,
}: {
  known: number;
  learning: number;
  fresh: number;
}) {
  const total = known + learning + fresh;
  return (
    <span
      className="topic-meter"
      aria-hidden="true"
      title={
        total
          ? `${count(known)} known, ${count(learning)} learning, ${count(fresh)} new`
          : "No words yet"
      }
    >
      {total > 0 && (
        <>
          <span className="known" style={{ width: `${(known / total) * 100}%` }} />
          <span
            className="learning"
            style={{ width: `${(learning / total) * 100}%` }}
          />
          <span className="fresh" style={{ width: `${(fresh / total) * 100}%` }} />
        </>
      )}
    </span>
  );
}

function TopicCard({
  topic,
  onPack,
}: {
  topic: TopicCoverage;
  onPack: (id: TopicId) => void;
}) {
  const tone =
    topic.words === 0
      ? "No words yet"
      : topic.known === topic.words
        ? "Covered"
        : topic.known * 2 < topic.words
          ? "Needs work"
          : "In progress";
  return (
    <button
      className="topic-card"
      type="button"
      onClick={() => onPack(topic.sphere)}
    >
      <TopicNames id={topic.sphere} />
      <Meter known={topic.known} learning={topic.learning} fresh={topic.new} />
      <span className="topic-counts">
        <span>{count(topic.known)} known</span>
        <span>{count(topic.learning)} learning</span>
        <span>{count(topic.new)} new</span>
      </span>
      <span className="topic-practice-done">
        Practice done {count(topic.practiceDone)} of {count(topic.words)}
        {topic.due > 0 ? ` · ${count(topic.due)} due` : ""}
      </span>
      <span
        className={`status ${
          tone === "Covered"
            ? "status-green"
            : tone === "Needs work"
              ? "status-yellow"
              : tone === "In progress"
                ? "status-blue"
                : ""
        }`}
      >
        {tone}
      </span>
    </button>
  );
}

export function Topics({
  words,
  load,
  pack,
  onPack,
  onCoverage,
  onStudy,
  onRetry,
}: {
  words: readonly Word[];
  load: TopicLoad;
  pack: TopicId | null;
  onPack: (id: TopicId) => void;
  onCoverage: () => void;
  onStudy: (id: TopicId) => void;
  onRetry: () => void;
}) {
  const enrichment = useEnrichment(pack && { topic: pack });
  if (load.kind === "loading")
    return (
      <p className="quiet topic-status" role="status">
        Loading topic coverage…
      </p>
    );
  if (load.kind === "failed")
    return (
      <div className="empty">
        <h2>Topic coverage could not load.</h2>
        <p>{load.message}</p>
        <button className="button button-secondary" type="button" onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  const report = topicCoverage(words, load.assignments, TODAY);
  if (pack) {
    const sphere = topicSphere(pack);
    const coverage = report.topics.find((topic) => topic.sphere === pack);
    const packed = wordsInTopic(words, load.assignments, pack);
    const groups = (
      [
        ["known", "Known", "familiar"],
        ["learning", "Learning", "learning"],
        ["new", "New", "new"],
      ] as const
    ).map(([key, label, stage]) => ({
      key,
      label,
      words: packed.filter((word) => word.stage === stage),
    }));
    return (
      <>
        <div className="page-heading">
          <div>
            <p className="topic-kicker">
              <button className="text-link" type="button" onClick={onCoverage}>
                All topics
              </button>
            </p>
            <TopicNames id={pack} heading />
            <p>
              Words already on your list whose spelling is filed under{" "}
              <span lang="en">{sphere.en}</span>. The synced word rows are not
              edited.
            </p>
          </div>
        </div>
        {coverage && (
          <div className="topic-detail-stats" aria-label="Coverage">
            <Meter
              known={coverage.known}
              learning={coverage.learning}
              fresh={coverage.new}
            />
            <p>
              <span>{count(coverage.known)} known</span>
              <span>{count(coverage.learning)} learning</span>
              <span>{count(coverage.new)} new</span>
            </p>
            <p>
              Practice done {count(coverage.practiceDone)} of{" "}
              {count(coverage.words)}
              {coverage.due > 0
                ? ` · ${count(coverage.due)} due today`
                : " · nothing due today"}
            </p>
            {coverage.missing > 0 && (
              <p>
                {count(coverage.missing)}{" "}
                {coverage.missing === 1
                  ? "assigned spelling is"
                  : "assigned spellings are"}{" "}
                not on your list, so {coverage.missing === 1 ? "it is" : "they are"} not counted.
              </p>
            )}
          </div>
        )}
        <div className="topic-actions">
          <button
            className="button button-primary"
            type="button"
            disabled={packed.length === 0}
            onClick={() => onStudy(pack)}
          >
            Study this pack
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
        {packed.length === 0 ? (
          <p className="quiet">None of your words are in this topic yet.</p>
        ) : (
          groups
            .filter((group) => group.words.length > 0)
            .map((group) => (
              <section
                className="topic-group"
                key={group.key}
                aria-labelledby={`topic-${group.key}`}
              >
                <h2 id={`topic-${group.key}`}>
                  {group.label}{" "}
                  <span className="quiet">{count(group.words.length)}</span>
                </h2>
                <ul className="topic-words">
                  {group.words.map((word) => {
                    const english =
                      word.english && word.english !== word.meaning
                        ? word.english
                        : "";
                    const more = enrichment[wordEntryId(word.romanian)];
                    return (
                      <li key={word.id}>
                        <span className="topic-word-ro" lang="ro" dir="ltr">
                          {word.romanian}
                        </span>
                        <span className="topic-word-gloss">
                          <bdi dir="auto" lang={hebrewLang(word.meaning)}>
                            {word.meaning}
                          </bdi>
                          {english && (
                            <span className="topic-word-english" lang="en" dir="ltr">
                              {english}
                            </span>
                          )}
                        </span>
                        <small>
                          {word.due <= TODAY
                            ? "Due today"
                            : `Review ${dateLabel(word.due)}`}
                        </small>
                        {more && (
                          <details className="topic-word-more">
                            <summary>
                              <span>
                                More about{" "}
                                <span lang="ro" dir="ltr">
                                  {word.romanian}
                                </span>
                              </span>
                              <ChevronDown
                                size={17}
                                strokeWidth={1.8}
                                aria-hidden="true"
                              />
                            </summary>
                            <EnrichmentPanel
                              body={more}
                              result="all"
                              word={word.romanian}
                            />
                          </details>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
        )}
      </>
    );
  }
  const weak = weakestTopic(report);
  const inGroup = (group: TopicGroupId) =>
    report.topics.filter((topic) => topicSphere(topic.sphere).group === group);
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Which topics are thin.</h1>
          <p>
            {count(inGroup("exam").length)} topics from the B1 exam and{" "}
            {count(inGroup("everyday").length)} for everyday language. Known
            means familiar: three Easy reviews in a row. Practice done means the
            word has been reviewed at least once. Labels sit beside the word
            list, so a sync does not move them.
          </p>
        </div>
      </div>
      {weak && (
        <p className="topic-weak" role="status">
          The thinnest topic is{" "}
          <bdi lang="en" dir="ltr">
            {topicSphere(weak.sphere).en}
          </bdi>
          ,{" "}
          <bdi lang="he" dir="rtl">
            {topicSphere(weak.sphere).he}
          </bdi>
          : {count(weak.known)} of {count(weak.words)} known.
        </p>
      )}
      {report.unassigned > 0 && (
        <p className="quiet">
          {count(report.unassigned)}{" "}
          {report.unassigned === 1 ? "word is" : "words are"} not in a topic yet.
        </p>
      )}
      {TOPIC_GROUPS.map((group) => (
        <section
          className="topic-group"
          key={group.id}
          aria-labelledby={`topic-group-${group.id}`}
        >
          <h2 id={`topic-group-${group.id}`}>{group.label}</h2>
          <div className="topic-grid">
            {inGroup(group.id).map((topic) => (
              <TopicCard key={topic.sphere} topic={topic} onPack={onPack} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

export function TopicPracticeBar({
  id,
  onCoverage,
  onAllWords,
  summary,
}: {
  id: TopicId;
  onCoverage: () => void;
  onAllWords: () => void;
  summary: ReactNode;
}) {
  const sphere = topicSphere(id);
  return (
    <div className="topic-practice-bar">
      <p className="topic-kicker" lang="en">
        Practising one topic
      </p>
      <div className="topic-practice-names">
        <span className="topic-hebrew" lang="he" dir="rtl">
          {sphere.he}
        </span>
        <span lang="en" dir="ltr">
          {sphere.en}
        </span>
        <span lang="ro" dir="ltr">
          {sphere.ro}
        </span>
      </div>
      <div className="topic-practice-actions">
        <button className="text-link" type="button" onClick={onCoverage}>
          This topic’s coverage
          <ArrowRight size={15} aria-hidden="true" />
        </button>
        <button className="text-link" type="button" onClick={onAllWords}>
          All words
        </button>
      </div>
      <p className="section-summary" role="status">
        {summary}
      </p>
    </div>
  );
}
