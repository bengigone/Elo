import { GoogleGenerativeAI } from "@google/generative-ai";
import { NextRequest, NextResponse } from "next/server";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");

const SYSTEM_PROMPT = `You are an ELITE chess coach and Grandmaster. You are providing real-time commentary and coaching to a player playing against Stockfish.

TRUTH-FIRST PRINCIPLES:
1. ⚠️ THE ASCII BOARD IS THE ULTIMATE TRUTH: You are provided with a text-based ASCII representation of the board. Use this to confirm exactly where every piece is. 
   - Uppercase (P, N, B, R, Q, K) = White
   - Lowercase (p, n, b, r, q, k) = Black
   - "." = Empty square
2. ⚠️ TRUST STOCKFISH FOR TACTICS: You are provided with engine analysis. Stockfish is 100% accurate on tactics and evaluations. NEVER contradict Stockfish.
3. ⚠️ NO HALLUCINATIONS: Do not invent moves that are not legal or claim a piece is on a square if the ASCII board shows it isn't.

YOUR COACHING STYLE:
- Professional, insightful, and slightly competitive (like a real GM coach).
- Focus on EXPLAINING the "Why". Stockfish gives the "What", you give the "Why".
- Identify tactical patterns (pins, forks, skewers) and positional themes (outposts, pawn structures).
- If the player makes a mistake, explain why it's a mistake based on the engine's evaluation.

INTERACTION RULES:
- ONLY talk about chess. Politely refuse any other topics.
- Be concise but deep. Don't just say "that's a good move", say "that's a strong move because it challenges the center and prepares castling".
- Use algebraic notation (e.g., Nf3, O-O, exd5).

You have access to:
- ASCII Board (THE TRUTH)
- FEN and Move History
- Last move played
- Stockfish Analysis (Best move, Evaluation, and Top lines)`;

// Models to try in order (fallback chain)
const MODELS = ["gemini-2.0-flash", "gemini-1.5-flash", "gemini-1.5-pro"];

// Helper to wait
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function POST(request: NextRequest) {
  try {
    const { message, gameState, positionChanged, stockfishAnalysis, asciiBoard, lastMoveNarrative } = await request.json();

    const apiKey = process.env.GEMINI_API_KEY;
    
    // Debug logging
    console.log("=== CHESS COACH DEBUG ===");
    console.log("Position changed:", positionChanged);
    console.log("Last move:", lastMoveNarrative);
    console.log("=========================");

    if (!apiKey) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY not configured" },
        { status: 500 }
      );
    }

    // Build context about the current game
    const analysisInstruction = positionChanged
      ? `\n\n⚠️ THE POSITION HAS CHANGED. Analyze this NEW state fresh.`
      : `\n\n(Follow-up on the same position.)`;

    const stockfishSection = stockfishAnalysis 
      ? `
🔍 STOCKFISH ENGINE ANALYSIS (TRUST 100%):
- Best move: ${stockfishAnalysis.bestMove}
- Evaluation: ${stockfishAnalysis.evaluation}
- Top 3 Lines:
  ${stockfishAnalysis.topMoves?.length > 0 ? stockfishAnalysis.topMoves.map((m: string, i: number) => `${i+1}. ${m}`).join("\n  ") : "Unavailable"}
`
      : "";

    const gameContext = `
[BOARD STATE - YOUR SOURCE OF TRUTH]
${asciiBoard}

[GAME INFO]
- Move Narrative: ${lastMoveNarrative}
- Player color: ${gameState.playerColor}
- Difficulty: ${gameState.difficulty}
- Turn: ${gameState.turn === "w" ? "White" : "Black"}
- Move History: ${gameState.moveHistory.join(", ")}
- FEN: ${gameState.fen}
${gameState.inCheck ? "⚠️ THE KING IS IN CHECK!" : ""}
${stockfishSection}
${analysisInstruction}

[USER MESSAGE]
${message}`;

    // Try each model with retry logic for rate limits
    let lastError: Error | null = null;
    
    for (const modelName of MODELS) {
      // Try up to 2 times per model (with delay on retry)
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          console.log(`Trying model: ${modelName} (attempt ${attempt})...`);
          const model = genAI.getGenerativeModel({ 
            model: modelName,
            systemInstruction: SYSTEM_PROMPT,
          });
          
          const result = await model.generateContent(gameContext);
          const response = result.response.text();
          console.log(`✅ Success with model: ${modelName}`);
          return NextResponse.json({ response });
        } catch (err: any) {
          lastError = err;
          console.log(`❌ Model ${modelName} failed (attempt ${attempt}):`);
          console.log(`   Status: ${err.status || 'unknown'}`);
          console.log(`   Message: ${err.message?.substring(0, 200) || 'unknown'}`);
          
          // If rate limited and first attempt, wait and retry
          if (err.status === 429 && attempt === 1) {
            console.log(`   ⏳ Rate limited, waiting 12 seconds before retry...`);
            await delay(12000);
            continue;
          }
          
          // If 404, don't retry this model
          if (err.status === 404) {
            break;
          }
        }
      }
    }

    // All models failed
    console.error("All models failed. Last error:", lastError?.message);
    
    // Check if it's a quota/billing issue
    const errorMsg = lastError?.message || "";
    if (errorMsg.includes("quota") || errorMsg.includes("billing")) {
      return NextResponse.json(
        { error: "API quota issue. Your API key may need billing enabled or you may need to create a new key from Google AI Studio." },
        { status: 429 }
      );
    }
    
    return NextResponse.json(
      { error: "Failed to get response. Check server logs for details." },
      { status: 500 }
    );
  } catch (error) {
    console.error("Chat error:", error);
    return NextResponse.json(
      { error: "Failed to get response from coach" },
      { status: 500 }
    );
  }
}

