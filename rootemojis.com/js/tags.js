// The tags people can pick from, grouped for the picker. In demo mode this list is used directly.
// With Supabase the list lives in the allowed_tags table (see supabase/more-tags.sql and more-tags-2.sql), and this is only the fallback.
// Tags that exist in the table but not in a group here show up under "Other".
// Every tag: lowercase letters, numbers and hyphens, at most 24 characters.
window.RE_TAG_GROUPS = {
  Feelings: [
    "happy", "sad", "angry", "love", "funny", "laugh", "cry", "cool", "shocked", "sleepy",
    "excited", "tired", "bored", "confused", "scared", "nervous", "proud", "embarrassed", "jealous", "silly",
    "smug", "shy", "sick", "relaxed", "annoyed", "hungry", "dizzy", "drunk", "lonely", "hopeful",
    "grateful", "determined", "disgusted", "mischievous", "worried", "stressed", "surprised", "calm", "chill", "vibing",
    "wholesome", "salty", "tilted", "evil", "blush", "crying-laughing", "smirk", "pain", "panic",
  ],
  Reactions: [
    "yes", "no", "thanks", "wow", "hype", "sus", "facepalm", "gg", "hello", "bye",
    "wave", "lol", "rip", "nice", "cheers", "sorry", "please", "congrats", "oof", "bruh",
    "yikes", "clap", "salute", "no-way", "ok", "thumbs-up", "thumbs-down", "agree", "disagree", "goodnight",
    "good-morning", "welcome", "lets-go", "come-on", "shush", "thinking", "shrug", "pray", "hug", "kiss",
    "wink", "eye-roll", "applause", "mic-drop", "afk", "brb", "lfg", "gl", "ez", "rekt",
    "wp", "gj", "nope",
  ],
  Animals: [
    "animal", "cat", "dog", "frog", "bird", "fish", "hamster", "bear", "rabbit", "fox",
    "horse", "monkey", "duck", "pig", "cow", "dragon", "wolf", "tiger", "lion", "panda",
    "koala", "penguin", "owl", "snake", "turtle", "bee", "butterfly", "spider", "shark", "whale",
    "octopus", "unicorn", "sheep", "goat", "deer", "mouse", "raccoon", "hedgehog", "chicken", "kitten",
    "puppy", "capybara", "axolotl", "seal", "crab",
  ],
  "Food and drink": [
    "food", "drink", "coffee", "pizza", "burger", "candy", "fruit", "cake", "ice-cream", "donut",
    "cookie", "bread", "egg", "pasta", "sushi", "taco", "fries", "chocolate", "tea", "milk",
    "beer", "wine", "cheese", "apple", "banana", "strawberry", "watermelon", "pineapple", "popcorn", "noodles",
    "rice", "meat", "soup", "salad", "snack",
  ],
  Gaming: [
    "gaming", "minecraft", "fortnite", "roblox", "valorant", "league", "zelda", "pokemon", "mario", "sonic",
    "among-us", "genshin", "esports", "controller", "joystick", "dice", "cards", "chess", "trophy", "medal",
    "loot", "level-up", "quest", "pvp", "speedrun", "stream", "streamer", "twitch", "youtube", "discord",
    "tiktok", "vtuber",
  ],
  "Memes and slang": [
    "meme", "pog", "kek", "copium", "based", "cringe", "sigma", "npc", "gigachad", "wojak",
    "pepe", "doomer", "bloomer", "doge", "trollface", "rickroll", "stonks", "reaction", "troll",
  ],
  "Music and media": [
    "music", "anime", "movie", "tv", "art", "kpop", "rock", "rap", "guitar", "piano",
    "headphones", "microphone", "podcast", "cinema", "series", "book", "comic", "manga", "cosplay", "painting",
    "drawing", "camera", "photo",
  ],
  Fun: [
    "party", "dance", "sports", "magic", "sword", "robot", "crown", "gem", "money", "boss",
  ],
  Objects: [
    "key", "lock", "bomb", "gift", "balloon", "candle", "lightbulb", "bell", "phone", "computer",
    "keyboard", "rocket", "car", "plane", "train", "ship", "bike", "house", "castle", "city",
    "flag", "map", "clock", "calendar", "battery", "magnet", "shield", "bow", "pickaxe", "hammer",
    "wrench", "potion", "scroll", "coin", "diamond", "ring", "crystal",
  ],
  "Nature and seasons": [
    "nature", "holiday", "birthday", "christmas", "halloween", "winter", "summer", "rain", "sun", "moon",
    "space", "flower", "tree", "ocean", "spring", "autumn", "snow", "cloud", "storm", "lightning",
    "rainbow", "wind", "mountain", "forest", "beach", "desert", "island", "volcano", "earth", "planet",
    "galaxy", "comet", "sunrise", "sunset", "night", "day", "easter", "valentine", "new-year", "thanksgiving",
    "pride",
  ],
  "People and body": [
    "person", "man", "woman", "child", "baby", "girl", "boy", "couple", "family", "muscle",
    "brain", "tongue", "nose", "ear", "mouth", "teeth", "foot", "finger", "fist", "thumb",
    "peace", "dab", "flex", "face", "hand", "eyes",
  ],
  Characters: [
    "mascot", "cat-girl", "maid", "knight", "wizard", "pirate", "ninja", "alien", "zombie", "vampire",
    "angel", "devil", "clown", "santa", "elf", "superhero", "villain", "king", "queen", "princess",
    "soldier", "doctor", "chef", "detective", "monster", "ghost", "skull", "spooky",
  ],
  "Look and style": [
    "cute", "pixel", "retro", "cartoon", "3d", "animated", "text", "neon", "glitch", "dark",
    "kawaii", "chibi", "sketch", "watercolor", "minimal", "flat", "glow", "gold", "silver", "black-and-white",
    "blurry", "low-res", "hd", "gif", "sticker", "stamp", "outline", "vector", "realistic", "symbol",
    "arrow", "check", "cross", "warning", "question", "exclamation", "number", "letter",
  ],
  Community: [
    "root", "tech", "heart", "fire", "star", "school", "work", "study", "homework", "exam",
    "office", "meeting", "code", "bug", "server", "admin", "moderator", "mod", "bot", "community",
    "role", "rules", "announcement", "event", "giveaway", "poll", "vote", "news", "update",
  ],
};
window.RE_TAGS = Object.values(window.RE_TAG_GROUPS).flat();
