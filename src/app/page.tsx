"use client";

import { useState, useCallback, useEffect, useRef, FormEvent } from "react";
import { Chess, Move, Square } from "chess.js";
import { Chessboard } from "react-chessboard";
import ReactMarkdown from "react-markdown";

type ChatMessage = {
  role: "user" | "coach";
  content: string;
};

type TimeControl = {
  label: string;
  initial: number; // seconds
  increment: number; // seconds
};

type Difficulty = {
  label: string;
  depth: number;
  description: string;
  elo?: number; // For UCI_LimitStrength mode
};

const TIME_CONTROLS: TimeControl[] = [
  { label: "∞ Free", initial: 0, increment: 0 }, // No clock
  { label: "1 min", initial: 60, increment: 0 },
  { label: "3 min", initial: 180, increment: 0 },
  { label: "5 min", initial: 300, increment: 0 },
  { label: "10 min", initial: 600, increment: 0 },
  { label: "3 | 2", initial: 180, increment: 2 },
  { label: "5 | 3", initial: 300, increment: 3 },
  { label: "15 | 10", initial: 900, increment: 10 },
  { label: "30 min", initial: 1800, increment: 0 },
];

const DIFFICULTIES: Difficulty[] = [
  { label: "Beginner", depth: 1, description: "~800 ELO", elo: 800 },
  { label: "Casual", depth: 2, description: "~1200 ELO", elo: 1200 },
  { label: "Intermediate", depth: 4, description: "~1600 ELO", elo: 1600 },
  { label: "Advanced", depth: 8, description: "~2000 ELO", elo: 2000 },
  { label: "Expert", depth: 12, description: "~2400 ELO", elo: 2400 },
  { label: "Maximum", depth: 20, description: "Full Stockfish 17" },
];

type GameState = "setup" | "playing" | "ended";
type PlayerColor = "white" | "black";

// Piece values for material calculation
const PIECE_VALUES: Record<string, number> = {
  p: 1, // pawn
  n: 3, // knight
  b: 3, // bishop
  r: 5, // rook
  q: 9, // queen
};

// Starting piece counts
const STARTING_PIECES = {
  white: { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 },
  black: { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 },
};

// Unicode piece symbols
const PIECE_SYMBOLS: Record<string, { white: string; black: string }> = {
  p: { white: "♙", black: "♟" },
  n: { white: "♘", black: "♞" },
  b: { white: "♗", black: "♝" },
  r: { white: "♖", black: "♜" },
  q: { white: "♕", black: "♛" },
};

function getASCIIBoard(game: Chess) {
  const board = game.board();
  let ascii = "  +-----------------+\n";
  const ranks = "87654321";

  for (let r = 0; r < 8; r++) {
    ascii += `${ranks[r]} | `;
    for (let f = 0; f < 8; f++) {
      const square = board[r][f];
      if (!square) {
        ascii += ". ";
      } else {
        const char = square.type;
        ascii +=
          (square.color === "w" ? char.toUpperCase() : char.toLowerCase()) +
          " ";
      }
    }
    ascii += "|\n";
  }
  ascii += "  +-----------------+\n";
  ascii += "    a b c d e f g h";
  return ascii;
}

function getCapturedPieces(game: Chess) {
  // Count current pieces on the board
  const currentPieces = {
    white: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
    black: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
  };

  const board = game.board();
  for (const row of board) {
    for (const square of row) {
      if (square) {
        const color = square.color === "w" ? "white" : "black";
        const piece = square.type as keyof typeof currentPieces.white;
        currentPieces[color][piece]++;
      }
    }
  }

  // Calculate captured pieces (what each side has taken)
  // White's captures = Black's missing pieces
  // Black's captures = White's missing pieces
  const whiteCaptured: string[] = []; // Pieces white has captured (black pieces)
  const blackCaptured: string[] = []; // Pieces black has captured (white pieces)

  for (const piece of ["q", "r", "b", "n", "p"] as const) {
    const blackMissing =
      STARTING_PIECES.black[piece] - currentPieces.black[piece];
    const whiteMissing =
      STARTING_PIECES.white[piece] - currentPieces.white[piece];

    for (let i = 0; i < blackMissing; i++) {
      whiteCaptured.push(piece);
    }
    for (let i = 0; i < whiteMissing; i++) {
      blackCaptured.push(piece);
    }
  }

  // Calculate material values
  const whiteMaterial = whiteCaptured.reduce(
    (sum, p) => sum + (PIECE_VALUES[p] || 0),
    0
  );
  const blackMaterial = blackCaptured.reduce(
    (sum, p) => sum + (PIECE_VALUES[p] || 0),
    0
  );
  const materialDiff = whiteMaterial - blackMaterial;

  return {
    whiteCaptured, // Black pieces captured by white
    blackCaptured, // White pieces captured by black
    materialDiff, // Positive = white ahead, negative = black ahead
  };
}

export default function ChessPage() {
  const [game, setGame] = useState(new Chess());
  const [gameState, setGameState] = useState<GameState>("setup");
  const [playerColor, setPlayerColor] = useState<PlayerColor>("white");
  const [selectedTimeControl, setSelectedTimeControl] = useState<TimeControl>(
    TIME_CONTROLS[2]
  );
  const [selectedDifficulty, setSelectedDifficulty] = useState<Difficulty>(
    DIFFICULTIES[1]
  );
  const [whiteTime, setWhiteTime] = useState(300);
  const [blackTime, setBlackTime] = useState(300);
  const [moveHistory, setMoveHistory] = useState<string[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  const [gameResult, setGameResult] = useState<string | null>(null);
  const [highlightSquares, setHighlightSquares] = useState<
    Record<string, React.CSSProperties>
  >({});
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(
    null
  );

  // Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);
  const chatContainerRef = useRef<HTMLDivElement>(null);

  // Moves panel state
  const [movesExpanded, setMovesExpanded] = useState(false);

  // Track move count when AI last analyzed (for re-analysis detection)
  const lastAnalyzedMoveCount = useRef<number>(0);

  const stockfishRef = useRef<Worker | null>(null);
  const stockfishReady = useRef<boolean>(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Function to get Stockfish analysis for the current position
  const getStockfishAnalysis = useCallback(
    (
      fen: string
    ): Promise<{
      bestMove: string;
      evaluation: string;
      topMoves: string[];
    }> => {
      return new Promise((resolve) => {
        if (!stockfishRef.current || !stockfishReady.current) {
          resolve({ bestMove: "unknown", evaluation: "unknown", topMoves: [] });
          return;
        }

        const analysisLines: { move: string; score: number; pv: string }[] = [];
        let bestMove = "";
        let timeoutId: NodeJS.Timeout;

        const handleAnalysis = (event: MessageEvent) => {
          const message = event.data;

          // Capture multipv info lines
          if (message.startsWith("info") && message.includes("score")) {
            const pvMatch = message.match(/pv\s+(.+)/);
            const scoreMatch = message.match(/score\s+(cp|mate)\s+(-?\d+)/);
            const multipvMatch = message.match(/multipv\s+(\d+)/);

            if (pvMatch && scoreMatch) {
              const pv = pvMatch[1];
              const move = pv.split(" ")[0]; // First move in PV
              const scoreType = scoreMatch[1];
              const scoreValue = parseInt(scoreMatch[2]);
              const multipv = multipvMatch ? parseInt(multipvMatch[1]) : 1;

              // Convert score: cp is centipawns, mate is mate-in-N
              let score: number;
              if (scoreType === "mate") {
                score =
                  scoreValue > 0 ? 10000 - scoreValue : -10000 - scoreValue;
              } else {
                score = scoreValue / 100; // Convert centipawns to pawns
              }

              // Store by multipv index
              analysisLines[multipv - 1] = {
                move,
                score,
                pv: pv,
              };
            }
          }

          // Capture the best move when analysis is done
          if (message.startsWith("bestmove")) {
            const match = message.match(/bestmove\s+(\S+)/);
            if (match) {
              bestMove = match[1];
            }

            clearTimeout(timeoutId);
            stockfishRef.current?.removeEventListener(
              "message",
              handleAnalysis
            );

            // Reset MultiPV to 1 for normal bot play
            stockfishRef.current?.postMessage("setoption name MultiPV value 1");

            // Format the results
            const topMoves = analysisLines
              .filter(Boolean)
              .slice(0, 3)
              .map((line) => {
                const evalStr =
                  line.score > 9000
                    ? `Mate in ${10000 - Math.abs(line.score)}`
                    : line.score < -9000
                    ? `Mate in ${10000 - Math.abs(line.score)} (for opponent)`
                    : `${line.score > 0 ? "+" : ""}${line.score.toFixed(1)}`;

                // Show move + evaluation + top 3 moves of PV
                const pvShort = line.pv.split(" ").slice(0, 4).join(" ");
                return `${line.move} (${evalStr}) - Line: ${pvShort}...`;
              });

            const mainEval = analysisLines[0]?.score;
            let evaluation = "equal";
            if (mainEval !== undefined) {
              if (mainEval > 9000)
                evaluation = `White mates in ${10000 - mainEval}`;
              else if (mainEval < -9000)
                evaluation = `Black mates in ${10000 + mainEval}`;
              else if (mainEval > 2) evaluation = "White is winning";
              else if (mainEval > 0.5) evaluation = "White is better";
              else if (mainEval < -2) evaluation = "Black is winning";
              else if (mainEval < -0.5) evaluation = "Black is better";
            }

            resolve({ bestMove, evaluation, topMoves });
          }
        };

        stockfishRef.current.addEventListener("message", handleAnalysis);

        // Timeout after 10 seconds to prevent hanging
        timeoutId = setTimeout(() => {
          stockfishRef.current?.removeEventListener("message", handleAnalysis);
          stockfishRef.current?.postMessage("stop");
          resolve({
            bestMove: "analysis timeout",
            evaluation: "unknown",
            topMoves: [],
          });
        }, 10000);

        // Request multipv analysis (top 3 moves)
        stockfishRef.current.postMessage("setoption name MultiPV value 3");
        stockfishRef.current.postMessage(`position fen ${fen}`);
        stockfishRef.current.postMessage("go depth 15"); // Deeper analysis for coaching
      });
    },
    []
  );

  // Initialize Stockfish
  useEffect(() => {
    if (typeof window !== "undefined") {
      stockfishRef.current = new Worker("/stockfish.js");

      const handleInit = (event: MessageEvent) => {
        const message = event.data;
        if (message === "uciok") {
          stockfishReady.current = true;
          stockfishRef.current?.removeEventListener("message", handleInit);
        }
      };

      stockfishRef.current.addEventListener("message", handleInit);
      stockfishRef.current.postMessage("uci");
    }
    return () => {
      stockfishRef.current?.terminate();
    };
  }, []);

  // Timer logic (skip if free play mode)
  useEffect(() => {
    if (gameState !== "playing" || selectedTimeControl.initial === 0) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    timerRef.current = setInterval(() => {
      const currentTurn = game.turn();
      if (currentTurn === "w") {
        setWhiteTime((prev) => {
          if (prev <= 1) {
            endGame("Black wins on time!");
            return 0;
          }
          return prev - 1;
        });
      } else {
        setBlackTime((prev) => {
          if (prev <= 1) {
            endGame("White wins on time!");
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [gameState, game.turn(), selectedTimeControl.initial]);

  const endGame = useCallback((result: string) => {
    setGameState("ended");
    setGameResult(result);
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  const checkGameEnd = useCallback(
    (currentGame: Chess) => {
      if (currentGame.isCheckmate()) {
        const winner = currentGame.turn() === "w" ? "Black" : "White";
        endGame(`Checkmate! ${winner} wins!`);
        return true;
      }
      if (currentGame.isDraw()) {
        if (currentGame.isStalemate()) {
          endGame("Draw by stalemate");
        } else if (currentGame.isThreefoldRepetition()) {
          endGame("Draw by repetition");
        } else if (currentGame.isInsufficientMaterial()) {
          endGame("Draw by insufficient material");
        } else {
          endGame("Draw by 50-move rule");
        }
        return true;
      }
      return false;
    },
    [endGame]
  );

  const makeBotMove = useCallback(() => {
    if (
      !stockfishRef.current ||
      gameState !== "playing" ||
      !stockfishReady.current
    )
      return;

    setIsThinking(true);
    const fen = game.fen();
    const botColor = playerColor === "white" ? "b" : "w";

    const handleMessage = (event: MessageEvent) => {
      const message = event.data;
      if (message.startsWith("bestmove")) {
        const move = message.split(" ")[1];
        if (move && move !== "(none)") {
          const gameCopy = new Chess(game.fen());
          try {
            const result = gameCopy.move({
              from: move.slice(0, 2),
              to: move.slice(2, 4),
              promotion: move.length > 4 ? move[4] : undefined,
            });
            if (result) {
              setGame(gameCopy);
              setMoveHistory((prev) => [...prev, result.san]);
              setLastMove({ from: result.from, to: result.to });
              // Add increment for bot's color
              if (botColor === "w") {
                setWhiteTime((prev) => prev + selectedTimeControl.increment);
              } else {
                setBlackTime((prev) => prev + selectedTimeControl.increment);
              }
              checkGameEnd(gameCopy);
            }
          } catch (e) {
            console.error("Invalid bot move:", e);
          }
        }
        setIsThinking(false);
        stockfishRef.current?.removeEventListener("message", handleMessage);
      }
    };

    stockfishRef.current.addEventListener("message", handleMessage);

    // Configure engine strength based on difficulty
    if (selectedDifficulty.elo) {
      stockfishRef.current.postMessage(
        "setoption name UCI_LimitStrength value true"
      );
      stockfishRef.current.postMessage(
        `setoption name UCI_Elo value ${selectedDifficulty.elo}`
      );
    } else {
      stockfishRef.current.postMessage(
        "setoption name UCI_LimitStrength value false"
      );
    }

    stockfishRef.current.postMessage(`position fen ${fen}`);
    stockfishRef.current.postMessage(`go depth ${selectedDifficulty.depth}`);
  }, [
    game,
    gameState,
    playerColor,
    selectedDifficulty.depth,
    selectedDifficulty.elo,
    selectedTimeControl.increment,
    checkGameEnd,
  ]);

  // Bot move trigger
  useEffect(() => {
    if (gameState !== "playing") return;
    const isPlayerTurn = (game.turn() === "w") === (playerColor === "white");
    if (!isPlayerTurn && !isThinking) {
      const timeout = setTimeout(makeBotMove, 500);
      return () => clearTimeout(timeout);
    }
  }, [game, gameState, playerColor, isThinking, makeBotMove]);

  const onDrop = useCallback(
    (sourceSquare: Square, targetSquare: Square, piece: string): boolean => {
      if (gameState !== "playing") return false;
      const isPlayerTurn = (game.turn() === "w") === (playerColor === "white");
      if (!isPlayerTurn) return false;

      const gameCopy = new Chess(game.fen());
      try {
        const move = gameCopy.move({
          from: sourceSquare,
          to: targetSquare,
          promotion: piece[1]?.toLowerCase() === "p" ? "q" : undefined,
        });
        if (move) {
          setGame(gameCopy);
          setMoveHistory((prev) => [...prev, move.san]);
          setLastMove({ from: move.from, to: move.to });
          // Add increment for player
          if (playerColor === "white") {
            setWhiteTime((prev) => prev + selectedTimeControl.increment);
          } else {
            setBlackTime((prev) => prev + selectedTimeControl.increment);
          }
          checkGameEnd(gameCopy);
          return true;
        }
      } catch (e) {
        return false;
      }
      return false;
    },
    [game, gameState, playerColor, selectedTimeControl.increment, checkGameEnd]
  );

  const startGame = useCallback(() => {
    const newGame = new Chess();
    setGame(newGame);
    setGameState("playing");
    setWhiteTime(selectedTimeControl.initial);
    setBlackTime(selectedTimeControl.initial);
    setMoveHistory([]);
    setGameResult(null);
    setLastMove(null);
    setIsThinking(false);
    setChatMessages([]);
    setChatInput("");
    lastAnalyzedMoveCount.current = 0;
  }, [selectedTimeControl]);

  const resign = useCallback(() => {
    const winner = playerColor === "white" ? "Black" : "White";
    endGame(`${winner} wins by resignation`);
  }, [playerColor, endGame]);

  const offerDraw = useCallback(() => {
    // Simple implementation - bot accepts draws in clearly drawn positions
    const gameCopy = new Chess(game.fen());
    if (gameCopy.isInsufficientMaterial()) {
      endGame("Draw agreed");
    } else {
      // Bot declines
      alert("Your opponent declined the draw offer.");
    }
  }, [game, endGame]);

  const newGame = useCallback(() => {
    setGameState("setup");
    setGame(new Chess());
    setMoveHistory([]);
    setGameResult(null);
    setLastMove(null);
    setChatMessages([]);
    setChatInput("");
    lastAnalyzedMoveCount.current = 0;
  }, []);

  const formatTime = (seconds: number): string => {
    // Free play mode - show infinity symbol
    if (selectedTimeControl.initial === 0) {
      return "∞";
    }
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  // Get square highlights
  const getSquareStyles = useCallback(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (lastMove) {
      styles[lastMove.from] = { backgroundColor: "rgba(255, 255, 0, 0.4)" };
      styles[lastMove.to] = { backgroundColor: "rgba(255, 255, 0, 0.4)" };
    }
    // Highlight king in check
    if (game.inCheck()) {
      const kingSquare = game
        .board()
        .flat()
        .find((sq) => sq?.type === "k" && sq.color === game.turn());
      if (kingSquare) {
        const files = "abcdefgh";
        const ranks = "87654321";
        const file = files[game.board().flat().indexOf(kingSquare) % 8];
        const rank =
          ranks[Math.floor(game.board().flat().indexOf(kingSquare) / 8)];
        styles[`${file}${rank}`] = { backgroundColor: "rgba(255, 0, 0, 0.5)" };
      }
    }
    return styles;
  }, [lastMove, game]);

  // Scroll chat to bottom when new messages arrive
  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop =
        chatContainerRef.current.scrollHeight;
    }
  }, [chatMessages]);

  // Send message to AI coach
  const sendChatMessage = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!chatInput.trim() || isChatLoading) return;

      const userMessage = chatInput.trim();
      setChatInput("");
      setChatMessages((prev) => [
        ...prev,
        { role: "user", content: userMessage },
      ]);
      setIsChatLoading(true);

      // Check if the position has changed since last analysis
      const currentMoveCount = moveHistory.length;
      const positionChanged =
        currentMoveCount !== lastAnalyzedMoveCount.current;

      // Get Stockfish analysis for the current position
      const currentFen = game.fen();
      const asciiBoard = getASCIIBoard(game);
      const stockfishAnalysis = await getStockfishAnalysis(currentFen);

      // Create a narrative of the last move
      const lastMoveNarrative =
        moveHistory.length > 0
          ? `${game.turn() === "w" ? "Black" : "White"} just played ${
              moveHistory[moveHistory.length - 1]
            }`
          : "The game just started.";

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: userMessage,
            positionChanged,
            stockfishAnalysis,
            asciiBoard,
            lastMoveNarrative,
            gameState: {
              fen: currentFen,
              moveHistory,
              playerColor,
              difficulty: selectedDifficulty.label,
              turn: game.turn(),
              isGameOver: gameState === "ended",
              gameResult,
              inCheck: game.inCheck(),
            },
          }),
        });

        const data = await response.json();

        if (data.error) {
          const errorMessage =
            response.status === 429
              ? "I'm a bit busy right now! Please wait a few seconds and try again. 🙏"
              : `Sorry, I had trouble responding: ${data.error}`;
          setChatMessages((prev) => [
            ...prev,
            { role: "coach", content: errorMessage },
          ]);
        } else {
          // Update the last analyzed move count on successful response
          lastAnalyzedMoveCount.current = currentMoveCount;
          setChatMessages((prev) => [
            ...prev,
            { role: "coach", content: data.response },
          ]);
        }
      } catch (error) {
        setChatMessages((prev) => [
          ...prev,
          {
            role: "coach",
            content: "Sorry, I couldn't connect. Please try again.",
          },
        ]);
      } finally {
        setIsChatLoading(false);
      }
    },
    [
      chatInput,
      isChatLoading,
      game,
      moveHistory,
      playerColor,
      selectedDifficulty.label,
      gameState,
      gameResult,
      getStockfishAnalysis,
    ]
  );

  return (
    <main className="min-h-screen bg-[#0f0f0f] text-[#f5f5f0]">
      {/* Background pattern */}
      <div className="fixed inset-0 opacity-[0.02] pointer-events-none">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23ffffff' fill-opacity='1'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`,
          }}
        />
      </div>

      {/* Header */}
      <header className="relative border-b border-[#333] bg-[#1a1a1a]/80 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded bg-gradient-to-br from-[#c9a227] to-[#b87333] flex items-center justify-center">
              <span className="text-2xl">♔</span>
            </div>
            <h1 className="text-2xl font-serif font-semibold tracking-tight gradient-text">
              Chess Arena
            </h1>
          </div>
          {gameState !== "setup" && (
            <button
              onClick={newGame}
              className="px-4 py-2 text-sm border border-[#333] rounded hover:bg-[#252525] transition-colors"
            >
              New Game
            </button>
          )}
        </div>
      </header>

      {/* Setup Modal */}
      {gameState === "setup" && (
        <div className="relative z-10 flex items-center justify-center min-h-[calc(100vh-73px)] p-4">
          <div className="w-full max-w-2xl bg-[#1a1a1a] border border-[#333] rounded-xl p-8 animate-fade-in shadow-2xl">
            <h2 className="text-3xl font-serif font-semibold mb-8 text-center gradient-text">
              New Game
            </h2>

            {/* Color Selection */}
            <div className="mb-8">
              <h3 className="text-sm uppercase tracking-wider text-[#a3a3a3] mb-4">
                Play as
              </h3>
              <div className="flex gap-4">
                {(["white", "black"] as PlayerColor[]).map((color) => (
                  <button
                    key={color}
                    onClick={() => setPlayerColor(color)}
                    className={`flex-1 py-4 rounded-lg border-2 transition-all duration-200 flex items-center justify-center gap-3 ${
                      playerColor === color
                        ? "border-[#c9a227] bg-[#c9a227]/10"
                        : "border-[#333] hover:border-[#555]"
                    }`}
                  >
                    <span className="text-3xl">
                      {color === "white" ? "♔" : "♚"}
                    </span>
                    <span className="capitalize font-medium">{color}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Time Control */}
            <div className="mb-8">
              <h3 className="text-sm uppercase tracking-wider text-[#a3a3a3] mb-4">
                Time Control
              </h3>
              <div className="grid grid-cols-4 gap-2">
                {TIME_CONTROLS.map((tc) => (
                  <button
                    key={tc.label}
                    onClick={() => setSelectedTimeControl(tc)}
                    className={`py-3 px-4 rounded-lg border transition-all duration-200 font-mono text-sm ${
                      selectedTimeControl.label === tc.label
                        ? "border-[#c9a227] bg-[#c9a227]/10 text-[#c9a227]"
                        : "border-[#333] hover:border-[#555]"
                    }`}
                  >
                    {tc.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Difficulty */}
            <div className="mb-8">
              <h3 className="text-sm uppercase tracking-wider text-[#a3a3a3] mb-4">
                Bot Difficulty
              </h3>
              <div className="grid grid-cols-3 gap-2">
                {DIFFICULTIES.map((diff) => (
                  <button
                    key={diff.label}
                    onClick={() => setSelectedDifficulty(diff)}
                    className={`py-3 px-4 rounded-lg border transition-all duration-200 text-left ${
                      selectedDifficulty.label === diff.label
                        ? "border-[#c9a227] bg-[#c9a227]/10"
                        : "border-[#333] hover:border-[#555]"
                    }`}
                  >
                    <div
                      className={`font-medium ${
                        selectedDifficulty.label === diff.label
                          ? "text-[#c9a227]"
                          : ""
                      }`}
                    >
                      {diff.label}
                    </div>
                    <div className="text-xs text-[#6b6b6b]">
                      {diff.description}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Start Button */}
            <button
              onClick={startGame}
              className="w-full py-4 bg-gradient-to-r from-[#c9a227] to-[#b87333] text-[#0f0f0f] font-semibold rounded-lg hover:opacity-90 transition-opacity btn-primary"
            >
              Start Game
            </button>
          </div>
        </div>
      )}

      {/* Game View */}
      {gameState !== "setup" && (
        <div className="relative max-w-7xl mx-auto px-6 py-8 animate-fade-in">
          <div className="flex flex-col lg:flex-row gap-8 items-start lg:items-stretch justify-center">
            {/* Left Panel - Board */}
            <div className="flex flex-col items-center">
              {/* Opponent Info & Clock */}
              {(() => {
                const { whiteCaptured, blackCaptured, materialDiff } =
                  getCapturedPieces(game);
                const opponentColor =
                  playerColor === "white" ? "black" : "white";
                const opponentCaptured =
                  opponentColor === "white" ? whiteCaptured : blackCaptured;
                const opponentAdvantage =
                  opponentColor === "white" ? materialDiff : -materialDiff;

                return (
                  <div className="w-full max-w-[600px] mb-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-[#252525] flex items-center justify-center border border-[#333]">
                          <span className="text-xl">
                            {playerColor === "white" ? "♚" : "♔"}
                          </span>
                        </div>
                        <div>
                          <div className="font-medium">Stockfish</div>
                          <div className="text-xs text-[#6b6b6b]">
                            {selectedDifficulty.label}
                          </div>
                        </div>
                        {isThinking && (
                          <div className="ml-2 flex items-center gap-1 text-xs text-[#c9a227]">
                            <div className="w-2 h-2 rounded-full bg-[#c9a227] animate-pulse-soft" />
                            Thinking...
                          </div>
                        )}
                      </div>
                      <div
                        className={`px-4 py-2 rounded-lg font-mono text-xl ${
                          selectedTimeControl.initial === 0
                            ? "bg-[#252525]"
                            : playerColor === "white"
                            ? blackTime <= 30
                              ? "bg-red-900/50 text-red-400 time-critical"
                              : "bg-[#252525]"
                            : whiteTime <= 30
                            ? "bg-red-900/50 text-red-400 time-critical"
                            : "bg-[#252525]"
                        }`}
                      >
                        {formatTime(
                          playerColor === "white" ? blackTime : whiteTime
                        )}
                      </div>
                    </div>
                    {/* Opponent's Captured Pieces */}
                    <div className="flex items-center gap-1 mt-1 ml-13 pl-[52px] min-h-[20px]">
                      <div className="flex items-center">
                        {opponentCaptured.map((piece, i) => (
                          <span
                            key={i}
                            className="text-sm -ml-1 first:ml-0 opacity-80"
                            style={{ textShadow: "0 0 2px rgba(0,0,0,0.5)" }}
                          >
                            {PIECE_SYMBOLS[piece]?.[playerColor] || ""}
                          </span>
                        ))}
                      </div>
                      {opponentAdvantage > 0 && (
                        <span className="text-xs text-[#a3a3a3] ml-1">
                          +{opponentAdvantage}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Chess Board */}
              <div className="chess-board">
                <Chessboard
                  position={game.fen()}
                  onPieceDrop={onDrop}
                  boardWidth={Math.min(
                    600,
                    typeof window !== "undefined" ? window.innerWidth - 48 : 600
                  )}
                  boardOrientation={playerColor}
                  customBoardStyle={{
                    borderRadius: "4px",
                  }}
                  customDarkSquareStyle={{ backgroundColor: "#7d945d" }}
                  customLightSquareStyle={{ backgroundColor: "#e8dcc4" }}
                  customSquareStyles={getSquareStyles()}
                  animationDuration={200}
                />
              </div>

              {/* Player Info & Clock */}
              {(() => {
                const { whiteCaptured, blackCaptured, materialDiff } =
                  getCapturedPieces(game);
                const myCaptured =
                  playerColor === "white" ? whiteCaptured : blackCaptured;
                const myAdvantage =
                  playerColor === "white" ? materialDiff : -materialDiff;
                const opponentColor =
                  playerColor === "white" ? "black" : "white";

                return (
                  <div className="w-full max-w-[600px] mt-4">
                    {/* Player's Captured Pieces */}
                    <div className="flex items-center gap-1 mb-1 ml-13 pl-[52px] min-h-[20px]">
                      <div className="flex items-center">
                        {myCaptured.map((piece, i) => (
                          <span
                            key={i}
                            className="text-sm -ml-1 first:ml-0 opacity-80"
                            style={{ textShadow: "0 0 2px rgba(0,0,0,0.5)" }}
                          >
                            {PIECE_SYMBOLS[piece]?.[opponentColor] || ""}
                          </span>
                        ))}
                      </div>
                      {myAdvantage > 0 && (
                        <span className="text-xs text-[#a3a3a3] ml-1">
                          +{myAdvantage}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#c9a227] to-[#b87333] flex items-center justify-center">
                          <span className="text-xl">
                            {playerColor === "white" ? "♔" : "♚"}
                          </span>
                        </div>
                        <div>
                          <div className="font-medium">You</div>
                          <div className="text-xs text-[#6b6b6b] capitalize">
                            {playerColor}
                          </div>
                        </div>
                      </div>
                      <div
                        className={`px-4 py-2 rounded-lg font-mono text-xl ${
                          selectedTimeControl.initial === 0
                            ? "bg-[#c9a227] text-[#0f0f0f]"
                            : playerColor === "white"
                            ? whiteTime <= 30
                              ? "bg-red-900/50 text-red-400 time-critical"
                              : "bg-[#c9a227] text-[#0f0f0f]"
                            : blackTime <= 30
                            ? "bg-red-900/50 text-red-400 time-critical"
                            : "bg-[#c9a227] text-[#0f0f0f]"
                        }`}
                      >
                        {formatTime(
                          playerColor === "white" ? whiteTime : blackTime
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Right Panel - Coach & Controls */}
            <div className="w-full lg:w-96 flex flex-col gap-3 lg:h-[750px] lg:self-start">
              {/* Game Result */}
              {gameResult && (
                <div className="p-4 bg-[#1a1a1a] border border-[#c9a227] rounded-lg text-center animate-slide-up">
                  <div className="text-lg font-semibold text-[#c9a227] mb-2">
                    Game Over
                  </div>
                  <div className="text-[#a3a3a3]">{gameResult}</div>
                  <button
                    onClick={newGame}
                    className="mt-4 w-full py-2 bg-[#c9a227] text-[#0f0f0f] rounded-lg font-medium hover:opacity-90 transition-opacity"
                  >
                    Play Again
                  </button>
                </div>
              )}

              {/* Game Controls */}
              {gameState === "playing" && (
                <div className="flex gap-2">
                  <button
                    onClick={resign}
                    className="flex-1 py-2 border border-[#333] rounded-lg hover:bg-[#252525] transition-colors text-sm"
                  >
                    Resign
                  </button>
                  <button
                    onClick={offerDraw}
                    className="flex-1 py-2 border border-[#333] rounded-lg hover:bg-[#252525] transition-colors text-sm"
                  >
                    Offer Draw
                  </button>
                </div>
              )}

              {/* AI Coach Chat - PRIMARY */}
              <div className="bg-[#1a1a1a] border border-[#333] rounded-lg overflow-hidden flex flex-col flex-1 min-h-0 max-h-full">
                <div className="px-4 py-3 border-b border-[#333] bg-gradient-to-r from-[#c9a227]/20 to-transparent flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-gradient-to-br from-[#c9a227] to-[#b87333] flex items-center justify-center text-xs">
                    🎓
                  </div>
                  <h3 className="text-sm uppercase tracking-wider text-[#c9a227] font-medium">
                    AI Coach
                  </h3>
                </div>

                {/* Chat Messages */}
                <div
                  ref={chatContainerRef}
                  className="flex-1 p-4 space-y-3 overflow-y-auto min-h-0"
                >
                  {chatMessages.length === 0 ? (
                    <div className="text-[#6b6b6b] text-sm text-center py-4">
                      <p className="mb-2">👋 Hi! I'm your chess coach.</p>
                      <p className="text-xs">
                        Ask me about moves, strategy, or what to do next!
                      </p>
                    </div>
                  ) : (
                    chatMessages.map((msg, index) => (
                      <div
                        key={index}
                        className={`flex ${
                          msg.role === "user" ? "justify-end" : "justify-start"
                        }`}
                      >
                        <div
                          className={`max-w-[85%] px-3 py-2 rounded-lg text-sm ${
                            msg.role === "user"
                              ? "bg-[#c9a227] text-[#0f0f0f]"
                              : "bg-[#252525] text-[#e5e5e0]"
                          }`}
                        >
                          {msg.role === "user" ? (
                            <p className="whitespace-pre-wrap">{msg.content}</p>
                          ) : (
                            <div className="prose prose-invert prose-sm max-w-none prose-p:my-3 prose-p:leading-relaxed prose-strong:text-[#c9a227] prose-ul:my-3 prose-li:my-1 prose-headings:my-3 first:prose-p:mt-0 last:prose-p:mb-0">
                              <ReactMarkdown>{msg.content}</ReactMarkdown>
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                  {isChatLoading && (
                    <div className="flex justify-start">
                      <div className="bg-[#252525] px-3 py-2 rounded-lg">
                        <div className="flex items-center gap-1">
                          <div
                            className="w-2 h-2 rounded-full bg-[#c9a227] animate-bounce"
                            style={{ animationDelay: "0ms" }}
                          />
                          <div
                            className="w-2 h-2 rounded-full bg-[#c9a227] animate-bounce"
                            style={{ animationDelay: "150ms" }}
                          />
                          <div
                            className="w-2 h-2 rounded-full bg-[#c9a227] animate-bounce"
                            style={{ animationDelay: "300ms" }}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Chat Input */}
                <form
                  onSubmit={sendChatMessage}
                  className="p-3 border-t border-[#333]"
                >
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Ask your coach..."
                      className="flex-1 bg-[#252525] border border-[#333] rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#c9a227] placeholder:text-[#6b6b6b]"
                      disabled={isChatLoading}
                    />
                    <button
                      type="submit"
                      disabled={isChatLoading || !chatInput.trim()}
                      className="px-4 py-2 bg-[#c9a227] text-[#0f0f0f] rounded-lg text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Send
                    </button>
                  </div>
                </form>
              </div>

              {/* Move History - Collapsible */}
              <div className="bg-[#1a1a1a] border border-[#333] rounded-lg overflow-hidden">
                <button
                  onClick={() => setMovesExpanded(!movesExpanded)}
                  className="w-full px-4 py-2 flex items-center justify-between hover:bg-[#252525]/50 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm uppercase tracking-wider text-[#a3a3a3]">
                      Moves
                    </h3>
                    <span className="text-xs text-[#6b6b6b]">
                      ({Math.ceil(moveHistory.length / 2)})
                    </span>
                  </div>
                  <span className="text-[#6b6b6b] text-sm">
                    {movesExpanded ? "▲" : "▼"}
                  </span>
                </button>
                {/* Last 3 moves or expanded view */}
                <div
                  className={`px-4 pb-3 ${
                    movesExpanded ? "" : "max-h-20"
                  } overflow-hidden`}
                >
                  {moveHistory.length === 0 ? (
                    <div className="text-[#6b6b6b] text-xs text-center py-2">
                      No moves yet
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-sm">
                      {(movesExpanded
                        ? moveHistory
                        : moveHistory.slice(-6)
                      ).map((move, index) => {
                        const actualIndex = movesExpanded
                          ? index
                          : moveHistory.length - 6 + index;
                        const displayIndex =
                          actualIndex < 0 ? index : actualIndex;
                        return (
                          <div key={displayIndex} className="py-0.5">
                            {displayIndex % 2 === 0 && (
                              <span className="text-[#6b6b6b] mr-1 text-xs">
                                {Math.floor(displayIndex / 2) + 1}.
                              </span>
                            )}
                            <span
                              className={
                                displayIndex === moveHistory.length - 1
                                  ? "text-[#c9a227]"
                                  : ""
                              }
                            >
                              {move}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Game Info */}
              <div className="bg-[#1a1a1a] border border-[#333] rounded-lg px-4 py-2">
                <div className="flex justify-between text-sm">
                  <div>
                    <span className="text-[#6b6b6b]">Time: </span>
                    <span className="font-mono">
                      {selectedTimeControl.label}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6b6b6b]">Level: </span>
                    <span>{selectedDifficulty.label}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
