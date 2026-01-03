# Chess Arena

A modern chess application built with Next.js where you can play against AI opponents at various difficulty levels.

## Features

- 🎮 **Play against AI** - Built-in chess engine with 6 difficulty levels
- 🎓 **AI Chess Coach** - Get real-time advice, move suggestions, and explanations
- ⏱️ **Time Controls** - Multiple time formats from bullet to classical
- ♟️ **Full Chess Rules** - Legal moves, castling, en passant, promotion
- 🎨 **Modern UI** - Beautiful dark theme with smooth animations
- 📝 **Move History** - Track all moves in algebraic notation

## Getting Started

### Prerequisites

- Node.js 18+
- npm or yarn

### Installation

```bash
# Install dependencies
npm install

# Set up environment variables (see below)
# Then run development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to play!

### Environment Variables

Create a `.env.local` file in the root directory:

```env
# Get your free API key from: https://aistudio.google.com/app/apikey
GEMINI_API_KEY=your_gemini_api_key_here
```

The AI Coach feature uses Google's Gemini 1.5 Flash model, which has a generous free tier (1500 requests/day).

## Tech Stack

- **Framework**: Next.js 14
- **UI**: React, Tailwind CSS
- **Chess Logic**: chess.js
- **Board**: react-chessboard
- **Engine**: Stockfish 17.1 WASM (via [nmrugg/stockfish.js](https://github.com/nmrugg/stockfish.js))

## Difficulty Levels

The AI uses Stockfish 17 with UCI_LimitStrength for accurate ELO simulation:

| Level        | ELO   | Description                |
| ------------ | ----- | -------------------------- |
| Beginner     | ~800  | Just learning the moves    |
| Casual       | ~1200 | Friendly practice          |
| Intermediate | ~1600 | A solid challenge          |
| Advanced     | ~2000 | Tournament strength        |
| Expert       | ~2400 | Grandmaster level          |
| Maximum      | Full  | Full Stockfish 17 strength |

## AI Coach

The built-in AI coach helps you improve while you play! Ask questions like:

- "What are the best moves here?"
- "Why did the bot play that move?"
- "Is my position good or bad?"
- "Should I castle now?"
- "What's the plan in this opening?"

The coach only discusses chess - it won't help with other topics! 🎓

## Future Features

- [ ] User authentication (Firebase)
- [ ] Game history & statistics
- [ ] Puzzles & training
- [ ] Opening book integration

## License

MIT
