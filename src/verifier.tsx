import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import {
  Button,
  Col,
  Container,
  Form,
  InputGroup,
  Row,
  Spinner,
  Table,
  Alert,
} from "react-bootstrap";
import { SubmitHandler, useForm } from "react-hook-form";

import {
  TERMINATING_HASH,
  PREV_CHAIN_LENGTH,
  PREV_TERMINATING_HASH,
} from "./constants";
import { GameResult, VerificationValues } from "./verifier.worker";
import bablogo from "../icons/bablogo.png";

const API_BASE =
  import.meta.env.VITE_API_URL ||
  (window.location.origin.includes("localhost")
    ? "http://localhost:9110"
    : `${window.location.origin.replace(/:\d+$/, "")}:9110`);

type TopValue = { value: number; prob: number; count: number };
type WindowStats = {
  count: number;
  mean: number;
  stddev: number;
  min: number;
  max: number;
  p50: number;
  p90: number;
  p99: number;
  topValues: TopValue[];
};

type StatsResponse = {
  windows: Record<string, WindowStats>;
};

export default function Verifier() {
  const [results, setResults] = useState<Array<GameResult>>([]);
  const [terminatingHash, setTerminatingHash] = useState<string | null>(null);
  const [isLoadingResults, setIsLoadingResults] = useState(false);
  const [isLoadingFinalHash, setIsLoadingFinalHash] = useState(false);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [isLoadingStats, setIsLoadingStats] = useState(false);

  const workerRef = useRef<Worker | null>();

  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  const fetchStats = useCallback(async () => {
    setIsLoadingStats(true);
    setStatsError(null);
    try {
      const res = await fetch(`${API_BASE}/stats?windows=1000,10000`);
      if (!res.ok) throw new Error(`stats http ${res.status}`);
      const json = (await res.json()) as StatsResponse;
      setStats(json);
    } catch (err: any) {
      console.error(err);
      setStatsError(err?.message || "failed to load stats");
    } finally {
      setIsLoadingStats(false);
    }
  }, []);

  useEffect(() => {
    void fetchStats();
  }, [fetchStats]);

  const params = new URLSearchParams(window.location.search);

  const {
    formState: { isValid },
    handleSubmit,
    register,
    watch,
  } = useForm<VerificationValues>({
    defaultValues: {
      iterations: 10,
      verifyChain: false,
      gameHash: params.get("hash") || "",
      gameNumber: params.has("game")
        ? parseInt(params.get("game") || "0")
        : undefined,
    },
  });

  // do all the heavy work in a worker to avoid blocking the main thread
  const startWebWorker = (values: VerificationValues) => {
    if (workerRef.current) {
      workerRef.current.terminate();
    }

    workerRef.current = new Worker(
      new URL("./verifier.worker.ts", import.meta.url),
      {
        type: "module",
      }
    );

    // update the UI when the worker posts messages
    workerRef.current.addEventListener("message", (response) => {
      const { gameResult, done, terminatingHash } = response.data;
      if (done) {
        setIsLoadingResults(false);
      } else if (gameResult) {
        setResults((prev) => [...prev, gameResult]);
      } else if (terminatingHash) {
        setIsLoadingFinalHash(false);
        setTerminatingHash(response.data.terminatingHash);
      }
    });

    workerRef.current.postMessage(values);
  };

  const onSubmit: SubmitHandler<VerificationValues> = async (values) => {
    setIsLoadingResults(true);
    if (values.verifyChain) {
      setIsLoadingFinalHash(true);
    }
    setResults([]);
    setTerminatingHash(null);
    startWebWorker(values);
  };

  const verifyChain = watch("verifyChain");
  // we need to prevent the UI from dynamically updating when changing the game number. (Only update when we click the submit button.)
  const isCurrentChain = results[0]?.id > PREV_CHAIN_LENGTH;
  const isLoading = isLoadingResults || isLoadingFinalHash;

  const windows = useMemo(() => {
    if (!stats) return [] as Array<[string, WindowStats]>;
    return Object.entries(stats.windows || {}).sort(
      ([a], [b]) => Number(a) - Number(b)
    );
  }, [stats]);

  return (
    <Container fluid className="p-4">
      <Row className="mb-0">
        <Col>
          <h1 className="mb-0">
            <img
              src={bablogo}
              style={{ height: "3rem", marginRight: ".5rem" }}
            />
            bustabit game verifier
          </h1>

          <small>
            <a
              href="https://github.com/bustabit/verifier"
              target="_blank"
              rel="noopener noreferrer"
              style={{
                textDecoration: "none",
              }}
            >
              source code
            </a>{" "}
            |{" "}
            <a
              href="https://bitcointalk.org/index.php?topic=5560454"
              target="_blank"
              rel="noopener noreferrer"
              style={{
                textDecoration: "none",
              }}
            >
              seeding event
            </a>
          </small>
        </Col>
      </Row>

      <Row className="mt-3 mb-2">
        <Col>
          <p>
            bustabit is provably fair, which means that players themselves can
            verify that the game outcomes were decided fairly. Here's how:
          </p>
          <ol>
            <li>
              Open the game information page of the game you'd like to verify.
              Copy & paste the hash and game number to the form below.
            </li>
            <li>
              Verify that the calculated game bust and hash in the table match
              the information on the game information page.
            </li>
            <li>
              Verify that the terminating hash matches the hash of the chain's
              last element.
            </li>
          </ol>
        </Col>
      </Row>

      <Row>
        <Col>
          <Form onSubmit={handleSubmit(onSubmit)}>
            <Form.Group className="mb-3">
              <InputGroup>
                <InputGroup.Text>Game hash</InputGroup.Text>
                <Form.Control
                  disabled={isLoading}
                  {...register("gameHash", {
                    required: true,
                    minLength: 64,
                    maxLength: 64,
                  })}
                />
              </InputGroup>
            </Form.Group>
            <Form.Group className="mb-2">
              <InputGroup>
                <InputGroup.Text>Game number</InputGroup.Text>
                <Form.Control
                  disabled={isLoading}
                  type="number"
                  {...register("gameNumber", {
                    required: true,
                    min: 1,
                    valueAsNumber: true,
                  })}
                />
              </InputGroup>
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Text className="text-muted">
                How many games do you want to verify?
              </Form.Text>
              <InputGroup>
                <InputGroup.Text>Iterations</InputGroup.Text>
                <Form.Control
                  disabled={isLoading}
                  type="number"
                  {...register("iterations", {
                    required: true,
                    min: 1,
                    max: 1000,
                  })}
                />
              </InputGroup>
            </Form.Group>
            <Form.Group className="mb-3" controlId="submitFlow">
              <Form.Check
                disabled={isLoading}
                label="Verify terminating hash"
                {...register("verifyChain")}
              />
            </Form.Group>
            <Button disabled={isLoading || !isValid} type="submit">
              Verify games {verifyChain ? "and terminating hash" : ""}
            </Button>
          </Form>
        </Col>
      </Row>

      {verifyChain ? (
        <Row className="mt-4">
          <Col>
            {isLoadingFinalHash ? (
              <>
                Hold tight, hashing through the hash chain to find terminating
                hash <Spinner animation="border" size="sm" />
              </>
            ) : (
              terminatingHash && (
                <>
                  <InputGroup>
                    <InputGroup.Text>Terminating hash</InputGroup.Text>
                    <Form.Control readOnly value={terminatingHash!} />
                  </InputGroup>
                  <Form.Text
                    className={
                      terminatingHash ===
                      (isCurrentChain
                        ? TERMINATING_HASH
                        : PREV_TERMINATING_HASH)
                        ? "text-success"
                        : "text-danger"
                    }
                  >
                    {terminatingHash ===
                    (isCurrentChain ? TERMINATING_HASH : PREV_TERMINATING_HASH)
                      ? "✅ This game is on the same hash chain as the terminating hash."
                      : "❌ This game is not on the same hash chain as the terminating hash."}{" "}
                  </Form.Text>
                </>
              )
            )}
          </Col>
        </Row>
      ) : null}

      <Row className="mt-2">
        <Col>
          {results.length ? (
            <>
              <Table striped hover responsive borderless>
                <thead>
                  <tr>
                    <th>Game</th>
                    <th>Bust</th>
                    <th>Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((result) => (
                    <tr key={result.id}>
                      <td>
                        <a
                          href={"https://bustabit.com/game/" + result.id}
                          target="_blank"
                          style={{
                            color: "inherit",
                            textDecoration: "none",
                          }}
                        >
                          {result.id}
                        </a>
                      </td>
                      <td
                        style={{ color: result.bust >= 1.98 ? "green" : "red" }}
                      >
                        {result.bust}x
                      </td>
                      <td>{result.hash}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>{" "}
              {isLoadingResults && (
                <>
                  Loading more game results{" "}
                  <Spinner animation="border" size="sm" />
                </>
              )}
            </>
          ) : (
            isLoadingResults && (
              <div className="mt-3">
                Loading game results <Spinner animation="border" size="sm" />
              </div>
            )
          )}
        </Col>
      </Row>

      <Row className="mt-4">
        <Col>
          <h4>Recent bust distribution & most probable next values</h4>
          <p className="text-muted">
            Empirical stats over the latest 1k and 10k busts. "Most probable
            next 100" is just the top-frequency multipliers (2 decimal bucket)
            observed in the window.
          </p>
          <div className="d-flex align-items-center gap-2 mb-2">
            <Button size="sm" onClick={() => void fetchStats()} disabled={isLoadingStats}>
              Refresh stats
            </Button>
            {isLoadingStats && <Spinner animation="border" size="sm" />}
            {statsError && <Alert variant="danger" className="mb-0">{statsError}</Alert>}
          </div>

          {windows.map(([windowSize, data]) => (
            <div key={windowSize} className="mb-4">
              <h5 className="mb-2">Last {windowSize} games</h5>
              {!data?.count ? (
                <div className="text-muted">No data yet.</div>
              ) : (
                <>
                  <Table size="sm" bordered responsive>
                    <thead>
                      <tr>
                        <th>Count</th>
                        <th>Mean</th>
                        <th>Stddev</th>
                        <th>Min</th>
                        <th>Max</th>
                        <th>P50</th>
                        <th>P90</th>
                        <th>P99</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>{data.count}</td>
                        <td>{data.mean.toFixed(2)}x</td>
                        <td>{data.stddev.toFixed(2)}</td>
                        <td>{data.min.toFixed(2)}x</td>
                        <td>{data.max.toFixed(2)}x</td>
                        <td>{data.p50.toFixed(2)}x</td>
                        <td>{data.p90.toFixed(2)}x</td>
                        <td>{data.p99.toFixed(2)}x</td>
                      </tr>
                    </tbody>
                  </Table>

                  <div style={{ maxHeight: 320, overflowY: "auto" }}>
                    <Table size="sm" bordered responsive>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Bust (x)</th>
                          <th>Probability</th>
                          <th>Count</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.topValues.map((entry, idx) => (
                          <tr key={`${entry.value}-${idx}`}>
                            <td>{idx + 1}</td>
                            <td>{entry.value.toFixed(2)}x</td>
                            <td>{(entry.prob * 100).toFixed(2)}%</td>
                            <td>{entry.count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                </>
              )}
            </div>
          ))}
        </Col>
      </Row>
    </Container>
  );
}
