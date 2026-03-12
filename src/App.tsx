import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  MessageSquare, BookOpen, Tv, ScrollText, Send, X, Sparkles, Brain, 
  ShieldAlert, Info, Search, Loader2, Plus, UserPlus, Save, PenTool, 
  Trash2, Settings, Key, Lock, MessageCircle, Zap, RotateCcw, Library, 
  Battery, BatteryCharging, Download, Upload, Image as ImageIcon, Edit
} from 'lucide-react';

// --- CONFIGURATION ---
let FREE_TIER_API_KEY = "";
try {
   // Safe check for Vite/React environments
   if (typeof import.meta !== 'undefined' && import.meta.env) {
       FREE_TIER_API_KEY = import.meta.env.VITE_GROQ_API_KEY || "";
   }
// eslint-disable-next-line @typescript-eslint/no-unused-vars
} catch (e) { /* empty */ }

const FREE_MESSAGE_LIMIT = 30;

// --- Types ---
type CanonMode = 'anime' | 'manga' | 'ln';

interface Character {
  id: string;
  name: string;
  series: string;
  avatarColor: string; 
  imageUrl?: string;
  description: string;
  isCustom?: boolean; 
  availableModes: CanonMode[]; 
  modes: {
    anime: { knowledge: string; power: string; greeting: string };
    manga: { knowledge: string; power: string; greeting: string };
    ln: { knowledge: string; power: string; greeting: string };
  };
}

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  mode?: CanonMode;
  shouldAnimate?: boolean; 
}

interface JikanCharacter {
  mal_id: number;
  name: string;
  images: { jpg: { image_url: string } };
  about: string;
  favorites: number;
}

// --- Helper Functions ---
const generateId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
};

// --- MARKDOWN RENDERER ---
const renderMessageContent = (content: string) => {
  const formatInline = (text: string) => {
      const parts = text.split(/(\*\*.*?\*\*|\*.*?\*)/g);
      return parts.map((part, i) => {
          if (part.startsWith('**') && part.endsWith('**')) {
              return <strong key={i} className="font-bold text-indigo-200">{part.slice(2, -2)}</strong>;
          }
          if (part.startsWith('*') && part.endsWith('*')) {
              return <em key={i} className="italic text-indigo-300/90">{part.slice(1, -1)}</em>;
          }
          return <span key={i}>{part}</span>;
      });
  };

  const lines = content.split('\n');
  const elements: React.ReactNode[] = [];
  let listBuffer: React.ReactNode[] = [];

  const flushList = (index: number) => {
      if (listBuffer.length > 0) {
          elements.push(<ul key={`ul-${index}`} className="list-disc pl-5 mb-3 space-y-1">{[...listBuffer]}</ul>);
          listBuffer = [];
      }
  };

  lines.forEach((line, i) => {
      const trimmed = line.trim();

      if (!trimmed) {
          flushList(i);
          return; 
      }

      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          const listContent = trimmed.substring(2);
          listBuffer.push(<li key={`li-${i}`}>{formatInline(listContent)}</li>);
          return;
      }

      if (trimmed.startsWith('#')) {
          flushList(i);
          const level = trimmed.match(/^#+/)?.[0].length || 0;
          const headingContent = trimmed.replace(/^#+\s*/, '');
          const fontSize = level === 1 ? 'text-xl' : level === 2 ? 'text-lg' : 'text-base';
          elements.push(<h3 key={`h-${i}`} className={`${fontSize} font-bold text-indigo-300 mt-4 mb-2 first:mt-0`}>{formatInline(headingContent)}</h3>);
          return;
      }

      flushList(i);
      elements.push(<p key={`p-${i}`} className="mb-2 last:mb-0 leading-relaxed">{formatInline(trimmed)}</p>);
  });

  flushList(lines.length);
  return <>{elements}</>;
};

// --- TYPEWRITER COMPONENT ---
const Typewriter = ({ text, onComplete, onUpdate }: { text: string; onComplete: () => void; onUpdate?: () => void }) => {
  const [displayLength, setDisplayLength] = useState(0);
  const SPEED_MS = 15; 

  useEffect(() => {
    if (displayLength < text.length) {
      const timeout = setTimeout(() => {
        setDisplayLength(prev => prev + 1);
        if (onUpdate) onUpdate(); 
      }, SPEED_MS);
      return () => clearTimeout(timeout);
    } else {
      const timeout = setTimeout(() => {
        onComplete();
      }, 100);
      return () => clearTimeout(timeout);
    }
  }, [displayLength, text, onComplete, onUpdate]);

  const currentText = text.slice(0, displayLength);
  
  return (
    <div className="animate-in fade-in duration-300">
      {renderMessageContent(currentText)}
      {displayLength < text.length && (
        <span className="inline-block w-2 h-4 bg-indigo-400 ml-1 animate-pulse align-middle"></span>
      )}
    </div>
  );
};

// --- Background Wall Images ---
const HERO_IMAGES = [
  "https://cdn.myanimelist.net/images/characters/11/427601.jpg", 
  "https://cdn.myanimelist.net/images/characters/9/131317.jpg", 
  "https://cdn.myanimelist.net/images/characters/9/310307.jpg", 
  "https://cdn.myanimelist.net/images/characters/2/83897.jpg", 
  "https://cdn.myanimelist.net/images/characters/2/72287.jpg", 
  "https://cdn.myanimelist.net/images/characters/4/33391.jpg", 
];

const INITIAL_CHARACTERS: Character[] = [];

export default function App() {
  const [characterList, setCharacterList] = useState<Character[]>(INITIAL_CHARACTERS);
  const [activeChatIds, setActiveChatIds] = useState<string[]>([]);
  const [selectedChar, setSelectedChar] = useState<Character | null>(null);
  const [canonMode, setCanonMode] = useState<CanonMode>('anime');
  const [chatHistory, setChatHistory] = useState<Record<string, Message[]>>({});
  const [inputValue, setInputValue] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'explore'>('explore');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<JikanCharacter[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [isCreatorOpen, setIsCreatorOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  
  const [apiKey, setApiKey] = useState(''); 
  const [messageCount, setMessageCount] = useState(0); 
  
  const [editingCharId, setEditingCharId] = useState<string | null>(null);
  const [newCharData, setNewCharData] = useState({ name: '', description: '', imageUrl: '' });

  const [hasLoaded, setHasLoaded] = useState(false); // Track if storage is loaded
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- Persistence Logic ---
  
  // 1. Load data on mount
  useEffect(() => {
    const storedKey = localStorage.getItem('otakuverse_api_key');
    if (storedKey) setApiKey(storedKey);

    // FIX: Daily Reset Logic
    const today = new Date().toDateString();
    const storedMsgData = localStorage.getItem('otakuverse_msg_data');
    if (storedMsgData) {
        try {
            const parsed = JSON.parse(storedMsgData);
            if (parsed.date === today) {
                setMessageCount(parsed.count || 0); // Still same day, keep count
            } else {
                setMessageCount(0); // New day! Reset to 0
            }
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        } catch(e) {
            setMessageCount(0);
        }
    }

    try {
      const savedHistory = localStorage.getItem('otakuverse_chat_history');
      const savedActiveIds = localStorage.getItem('otakuverse_active_chats');
      const savedCharList = localStorage.getItem('otakuverse_char_list');

      if (savedHistory) setChatHistory(JSON.parse(savedHistory));
      
      let parsedList: Character[] = [];
      if (savedCharList) {
          parsedList = JSON.parse(savedCharList);
          setCharacterList(parsedList);
      }
      
      let activeIds: string[] = [];
      if (savedActiveIds) {
          activeIds = JSON.parse(savedActiveIds);
          setActiveChatIds(activeIds);
      }
      
      if (activeIds.length > 0 && parsedList.length > 0) {
          const firstActiveChar = parsedList.find(c => c.id === activeIds[0]);
          if (firstActiveChar) {
              setSelectedChar(firstActiveChar);
              setCanonMode(switchToValidMode(firstActiveChar, 'anime'));
          }
      }
    } catch (e) {
      console.error("Failed to load local storage data", e);
    }
    setHasLoaded(true);
  }, []);

  // 2. Save data on change (Only after initial load is complete)
  useEffect(() => {
    if (!hasLoaded) return;
    localStorage.setItem('otakuverse_chat_history', JSON.stringify(chatHistory));
  }, [chatHistory, hasLoaded]);

  useEffect(() => {
    if (!hasLoaded) return;
    localStorage.setItem('otakuverse_active_chats', JSON.stringify(activeChatIds));
  }, [activeChatIds, hasLoaded]);

  useEffect(() => {
    if (!hasLoaded) return;
    localStorage.setItem('otakuverse_char_list', JSON.stringify(characterList));
  }, [characterList, hasLoaded]);

  // FIX: Save Message Count with Date
  useEffect(() => {
    if (!hasLoaded) return;
    const today = new Date().toDateString();
    localStorage.setItem('otakuverse_msg_data', JSON.stringify({
        count: messageCount,
        date: today
    }));
  }, [messageCount, hasLoaded]);


  const handleSaveApiKey = (key: string) => {
    setApiKey(key);
    localStorage.setItem('otakuverse_api_key', key);
  };

  const handleClearData = () => {
    if (window.confirm("Are you sure? This will delete all chat history and custom characters.")) {
      localStorage.clear();
      window.location.reload();
    }
  };

  const handleExportData = () => {
    const data = {
      version: 1,
      timestamp: Date.now(),
      characters: characterList,
      chats: chatHistory,
      activeIds: activeChatIds,
      msgCount: messageCount
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `otakuverse_backup_${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportData = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target?.result as string);
        if (data.characters) setCharacterList(data.characters);
        if (data.chats) setChatHistory(data.chats);
        if (data.activeIds) setActiveChatIds(data.activeIds);
        if (data.msgCount) setMessageCount(data.msgCount);
        
        alert("Backup restored successfully!");
        setIsSettingsOpen(false);
      } catch (err) {
        console.error("Import failed", err);
        alert("Failed to parse backup file.");
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const customCharacters = characterList.filter(c => c.isCustom);
  const animeCharacters = characterList.filter(c => !c.isCustom);
  const activeChats = characterList.filter(c => activeChatIds.includes(c.id));
  
  const currentMessages = selectedChar ? (chatHistory[selectedChar.id] || []) : [];

  const switchToValidMode = (char: Character, currentMode: CanonMode) => {
    if (char.availableModes.includes(currentMode)) return currentMode;
    if (char.availableModes.includes('ln')) return 'ln';
    if (char.availableModes.includes('manga')) return 'manga';
    if (char.availableModes.includes('anime')) return 'anime';
    return 'ln'; 
  };

  const handleCharacterSelect = (char: Character) => {
    if (!chatHistory[char.id]) {
        const validMode = switchToValidMode(char, canonMode);
        setChatHistory(prev => ({
            ...prev,
            [char.id]: [{
                id: 'welcome',
                role: 'assistant',
                content: char.modes[validMode].greeting,
                mode: validMode,
                shouldAnimate: false 
            }]
        }));
    }

    const validMode = switchToValidMode(char, canonMode);
    setCanonMode(validMode); 
    setSelectedChar(char);
    if (window.innerWidth < 768) setIsSidebarOpen(false);
  };

  const handleSearch = (query: string) => {
    setSearchQuery(query);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    if (!query.trim()) {
      setSearchResults([]);
      return;
    }

    setIsSearching(true);
    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const res = await fetch(`https://api.jikan.moe/v4/characters?q=${query}&limit=10&order_by=favorites&sort=desc`);
        if (res.status === 429) {
            console.warn("Rate limit hit, slowing down.");
            setIsSearching(false);
            return;
        }
        const data = await res.json();
        const uniqueResults = data.data 
          ? Array.from(new Map(data.data.map((item: JikanCharacter) => [item.mal_id, item])).values())
          : [];
        setSearchResults(uniqueResults as JikanCharacter[]);
      } catch (error) {
        console.error("Failed to fetch characters", error);
      } finally {
        setIsSearching(false);
      }
    }, 500); 
  };

  const generateCharacterProfile = async (jikanChar: JikanCharacter) => {
    setIsGenerating(true);
    setSearchQuery(''); 
    setSearchResults([]);

    try {
      await new Promise(r => setTimeout(r, 600)); 
      
      const response = await fetch(`https://api.jikan.moe/v4/characters/${jikanChar.mal_id}/full`);
      if (!response.ok) throw new Error("Failed to fetch details");
      
      const data = await response.json();
      const detailedChar = data.data;

      let seriesTitle = "Unknown Series";
      const availableModes: CanonMode[] = [];

      if (detailedChar.anime && detailedChar.anime.length > 0) {
        seriesTitle = detailedChar.anime[0].anime.title;
        availableModes.push('anime');
      }
      
      if (detailedChar.manga && detailedChar.manga.length > 0) {
        if (seriesTitle === "Unknown Series") seriesTitle = detailedChar.manga[0].manga.title;
        availableModes.push('manga');
        availableModes.push('ln'); 
      } else {
        if (availableModes.includes('anime')) availableModes.push('ln');
      }

      if (availableModes.length === 0) availableModes.push('ln');

      setTimeout(() => {
        const newCharacter: Character = {
          id: jikanChar.mal_id.toString(),
          name: jikanChar.name,
          series: seriesTitle,
          avatarColor: "bg-gray-700",
          imageUrl: jikanChar.images.jpg.image_url,
          description: detailedChar.about ? detailedChar.about.substring(0, 500) + "..." : "A mysterious character.",
          isCustom: false,
          availableModes: availableModes, 
          modes: {
            anime: {
              knowledge: `Events of ${seriesTitle} (Anime)`,
              power: "Standard Canon Level",
              greeting: `Hey, I'm ${jikanChar.name} from ${seriesTitle}. I only know what's happened in the anime so far!`
            },
            manga: {
              knowledge: "Current Manga Chapters",
              power: "Advanced / Current Arc",
              greeting: `(Manga Spoilers) You want to talk about the latest chapters of ${seriesTitle}? I'm ready.`
            },
            ln: {
              knowledge: "Source Material / Wiki",
              power: "Peak / Prime Version",
              greeting: `I know everything about my destiny. Nothing is hidden from me here.`
            }
          }
        };

        setCharacterList(prev => {
          if (prev.find(c => c.id === newCharacter.id)) return prev;
          return [...prev, newCharacter];
        });
        
        handleCharacterSelect(newCharacter);
        setIsGenerating(false);
      }, 1000);

    } catch (error) {
      console.error("Failed to fetch character details", error);
      setIsGenerating(false);
      alert("Could not fetch full details (Rate Limit?). Try again in a moment.");
    }
  };

  const handleEditCharacter = (char: Character, e: React.MouseEvent) => {
    e.stopPropagation();
    setNewCharData({
        name: char.name,
        description: char.description,
        imageUrl: char.imageUrl || ''
    });
    setEditingCharId(char.id);
    setIsCreatorOpen(true);
  };

  const handleSaveCustomCharacter = () => {
    if (!newCharData.name || !newCharData.description) return;

    if (editingCharId) {
        setCharacterList(prev => prev.map(c => {
            if (c.id === editingCharId) {
                return {
                    ...c,
                    name: newCharData.name,
                    description: newCharData.description,
                    imageUrl: newCharData.imageUrl || undefined,
                };
            }
            return c;
        }));

        if (selectedChar?.id === editingCharId) {
            setSelectedChar(prev => prev ? ({
                ...prev,
                name: newCharData.name,
                description: newCharData.description,
                imageUrl: newCharData.imageUrl || undefined
            }) : null);
        }
    } else {
        const customChar: Character = {
            id: `custom-${generateId()}`,
            name: newCharData.name,
            series: "Custom Character",
            avatarColor: "bg-pink-600",
            imageUrl: newCharData.imageUrl || undefined,
            description: newCharData.description,
            isCustom: true,
            availableModes: ['anime', 'manga', 'ln'], 
            modes: {
                anime: { knowledge: "Custom", power: "Custom", greeting: "Hello. I am ready to chat." },
                manga: { knowledge: "Custom", power: "Custom", greeting: "Hello. I am ready to chat." },
                ln: { knowledge: "Custom", power: "Custom", greeting: "Hello. I am ready to chat." }
            }
        };
        setCharacterList(prev => [...prev, customChar]);
        handleCharacterSelect(customChar);
    }

    setIsCreatorOpen(false);
    setNewCharData({ name: '', description: '', imageUrl: '' });
    setEditingCharId(null);
  };

  const deleteChat = (charId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveChatIds(prev => prev.filter(id => id !== charId));
    
    if (selectedChar?.id === charId) {
        const remaining = activeChatIds.filter(id => id !== charId);
        if (remaining.length > 0) {
            const nextChar = characterList.find(c => c.id === remaining[0]);
            if (nextChar) setSelectedChar(nextChar);
        } else {
            setSelectedChar(null); 
        }
    }
  };

  const deleteCharacter = (charId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCharacterList(prev => prev.filter(c => c.id !== charId));
    setActiveChatIds(prev => prev.filter(id => id !== charId));
    if (selectedChar?.id === charId) {
        setSelectedChar(null);
    }
  };

  const handleResetChat = () => {
    if (!selectedChar) return;
    
    if (window.confirm(`Are you sure you want to reset your conversation with ${selectedChar.name}?`)) {
        const validMode = switchToValidMode(selectedChar, canonMode);
        
        setChatHistory(prev => ({
            ...prev,
            [selectedChar.id]: [{
                id: 'welcome',
                role: 'assistant',
                content: selectedChar.modes[validMode].greeting,
                mode: validMode,
                shouldAnimate: true 
            }]
        }));
    }
  };

  const handleAnimationComplete = useCallback((charId: string, msgId: string) => {
    setChatHistory(prev => {
        const charHistory = prev[charId] || [];
        const msgIndex = charHistory.findIndex(m => m.id === msgId);
        
        if (msgIndex === -1) return prev;
        
        const newHistory = [...charHistory];
        newHistory[msgIndex] = { ...newHistory[msgIndex], shouldAnimate: false };
        
        return { ...prev, [charId]: newHistory };
    });
  }, []);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selectedChar, chatHistory, isTyping]);


  const callOpenRouter = async (userMessage: string, systemPrompt: string, history: Message[]) => {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": window.location.origin, 
        "X-Title": "AnimeChatV2"
      },
      body: JSON.stringify({
        "model": "gryphe/mythomax-l2-13b", 
        "messages": [
          { "role": "system", "content": systemPrompt },
          ...history.map(m => ({ role: m.role, content: m.content })),
          { "role": "user", "content": userMessage }
        ]
      })
    });
    
    // NEW: Catch OpenRouter rate limits gracefully
    if (response.status === 429) throw new Error("RATE_LIMIT");
    
    const data = await response.json();
    if (data.error) throw new Error(data.error.message || "OpenRouter Error");
    return data.choices[0].message.content;
  };

  const callGroqFree = async (userMessage: string, systemPrompt: string, history: Message[]) => {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${FREE_TIER_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        "model": "llama-3.3-70b-versatile",
        "messages": [
          { "role": "system", "content": systemPrompt },
          ...history.map(m => ({ role: m.role, content: m.content })),
          { "role": "user", "content": userMessage }
        ],
        "temperature": 0.9,
        "max_tokens": 1024
      })
    });

    // NEW: Catch Groq rate limits gracefully (The 429 Error)
    if (response.status === 429) throw new Error("RATE_LIMIT");

    const data = await response.json();
    if (data.error) throw new Error(data.error.message || "Groq Error");
    return data.choices[0].message.content;
  };

  const fetchAIResponse = async (userMessage: string) => {
    if (!selectedChar) return "";

    try {
      const modeData = selectedChar.modes[canonMode];
      
      const systemPrompt = `
        You are roleplaying as ${selectedChar.name} from ${selectedChar.series}.
        IDENTITY & PERSONALITY: ${selectedChar.description}
        CONTEXT:
        Current Timeline Knowledge: ${modeData.knowledge}
        Power Level: ${modeData.power}
        INSTRUCTIONS:
        1. Embody the Personality.
        2. Use *asterisks* for actions. Do NOT prefix your name.
        3. Keep responses conversational (2-4 sentences). 
        4. Do NOT spoil events beyond your "Current Timeline Knowledge".
      `;

      // NEW: Sliding Window. We only send the last 6 messages to save massive amounts of tokens!
      const recentHistory = currentMessages.slice(-6);

      if (apiKey) {
        return await callOpenRouter(userMessage, systemPrompt, recentHistory);
      } else {
        if (messageCount >= FREE_MESSAGE_LIMIT) {
             return `[SYSTEM] 🛑 Free daily limit reached (${FREE_MESSAGE_LIMIT}/${FREE_MESSAGE_LIMIT}).\n\nPlease enter your own OpenRouter API Key in Settings to continue chatting, or come back tomorrow for 30 more messages!`;
        }
        
        if (!FREE_TIER_API_KEY) {
             return `[SYSTEM] Developer Free Tier Key is not configured. Please enter your own OpenRouter key in the Settings to start chatting!`;
        }

        const result = await callGroqFree(userMessage, systemPrompt, recentHistory);
        setMessageCount(prev => prev + 1); 
        return result;
      }

    } catch (error) {
      console.error("AI Error:", error);
      
      const msg = (error as Error).message;
      // NEW: Catch our specific RATE_LIMIT error and display a graceful user message
      if (msg === "RATE_LIMIT" || msg.includes("429")) {
         return `*(System: ${selectedChar.name} is overwhelmed with messages right now! Give them a few seconds to catch their breath before sending another message.)* ⏳`;
      }
      
      return `*System Error*: ${msg}.`;
    }
  };

  const handleSendMessage = async () => {
    if (!inputValue.trim() || !selectedChar) return;

    if (!activeChatIds.includes(selectedChar.id)) {
        setActiveChatIds(prev => [selectedChar.id, ...prev]);
    }

    const newMsg: Message = {
      id: generateId(),
      role: 'user',
      content: inputValue,
      mode: canonMode,
      shouldAnimate: false 
    };

    setChatHistory(prev => ({
        ...prev,
        [selectedChar.id]: [...(prev[selectedChar.id] || []), newMsg]
    }));
    
    setInputValue('');
    setIsTyping(true);

    const aiContent = await fetchAIResponse(inputValue);

    setIsTyping(false);
    const response: Message = {
      id: generateId(),
      role: 'assistant',
      content: aiContent,
      mode: canonMode,
      shouldAnimate: true 
    };

    setChatHistory(prev => ({
        ...prev,
        [selectedChar.id]: [...(prev[selectedChar.id] || []), response]
    }));
  };

  const ModeIcon = ({ mode }: { mode: CanonMode }) => {
    switch (mode) {
      case 'anime': return <Tv size={16} />;
      case 'manga': return <BookOpen size={16} />;
      case 'ln': return <ScrollText size={16} />;
    }
  };

  return (
    <div className="flex h-screen bg-[#0f1117] text-gray-100 font-sans overflow-hidden">
      
      {/* Settings Modal */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#161b22] w-full max-w-md rounded-2xl border border-gray-700 shadow-2xl p-6">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <Settings size={20} /> Settings
              </h2>
              <button onClick={() => setIsSettingsOpen(false)} className="text-gray-400 hover:text-white"><X size={24} /></button>
            </div>
            <div className="space-y-6">
              
              {/* STATUS CARD */}
              <div className={`p-4 rounded-xl border ${apiKey ? 'bg-green-900/10 border-green-800' : 'bg-indigo-900/10 border-indigo-800'}`}>
                <div className="flex justify-between items-start mb-2">
                    <span className="text-sm font-bold text-gray-300">{apiKey ? 'PRO MODE' : 'FREE TIER'}</span>
                    {apiKey ? <Sparkles size={16} className="text-green-400"/> : <BatteryCharging size={16} className="text-indigo-400"/>}
                </div>
                {apiKey ? (
                    <p className="text-xs text-green-400">Using custom OpenRouter Key. No message limits.</p>
                ) : (
                    <div>
                        <div className="flex justify-between text-xs text-gray-400 mb-1">
                            <span>Messages Today</span>
                            <span>{messageCount} / {FREE_MESSAGE_LIMIT}</span>
                        </div>
                        <div className="w-full bg-gray-700 rounded-full h-2 overflow-hidden">
                            <div 
                                className={`h-full transition-all duration-500 ${messageCount >= FREE_MESSAGE_LIMIT ? 'bg-red-500' : 'bg-indigo-500'}`} 
                                style={{ width: `${Math.min(100, (messageCount / FREE_MESSAGE_LIMIT) * 100)}%` }}
                            />
                        </div>
                        <p className="text-xs text-gray-500 mt-2">Enter a key below to remove daily limits.</p>
                    </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-400 mb-2 flex items-center gap-2"><Key size={14} /> OpenRouter API Key (Optional)</label>
                <input type="password" value={apiKey} onChange={e => handleSaveApiKey(e.target.value)} className="w-full bg-[#0d1117] border border-gray-700 rounded-lg px-4 py-3 focus:border-indigo-500 focus:outline-none transition-colors text-white" placeholder="sk-or-..." />
                <p className="text-xs text-gray-500 mt-2">Required for uncensored models & unlimited chatting.</p>
              </div>

              {/* Data Management Section */}
              <div className="pt-4 border-t border-gray-800">
                <h3 className="text-xs font-bold text-gray-400 uppercase mb-2">Data Management</h3>
                <div className="flex gap-2">
                    <button onClick={handleExportData} className="flex-1 py-2 bg-gray-800 hover:bg-gray-700 text-gray-200 rounded-lg text-sm transition-colors flex items-center justify-center gap-2 border border-gray-700">
                        <Download size={14} /> Backup Data
                    </button>
                    <button onClick={() => fileInputRef.current?.click()} className="flex-1 py-2 bg-gray-800 hover:bg-gray-700 text-gray-200 rounded-lg text-sm transition-colors flex items-center justify-center gap-2 border border-gray-700">
                        <Upload size={14} /> Restore Data
                    </button>
                    <input type="file" ref={fileInputRef} onChange={handleImportData} className="hidden" accept=".json" />
                </div>
              </div>

              {/* Danger Zone */}
              <div className="pt-4 border-t border-gray-800">
                <h3 className="text-xs font-bold text-red-500 uppercase mb-2">Danger Zone</h3>
                <button onClick={handleClearData} className="w-full py-2 bg-red-900/20 hover:bg-red-900/40 border border-red-900/50 text-red-400 rounded-lg text-sm transition-colors flex items-center justify-center gap-2">
                  <RotateCcw size={14} /> Reset All Data & Chats
                </button>
              </div>
            </div>
            <div className="mt-6">
              <button onClick={() => setIsSettingsOpen(false)} className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold shadow-lg shadow-indigo-900/20 transition-all">Done</button>
            </div>
          </div>
        </div>
      )}

      {/* Creator Modal */}
      {isCreatorOpen && (
        <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#161b22] w-full max-w-md rounded-2xl border border-gray-700 shadow-2xl flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-gray-700 flex justify-between items-center">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                {editingCharId ? <Edit size={24} className="text-yellow-500"/> : <Plus size={24} className="text-green-500"/>} 
                {editingCharId ? "Edit Character" : "Create Custom Character"}
              </h2>
              <button onClick={() => setIsCreatorOpen(false)} className="text-gray-400 hover:text-white"><X size={24} /></button>
            </div>
            <div className="p-6 space-y-6 overflow-y-auto">
              <div>
                <label className="block text-sm font-medium text-gray-400 mb-2">Name</label>
                <input type="text" value={newCharData.name} onChange={e => setNewCharData({...newCharData, name: e.target.value})} className="w-full bg-[#0d1117] border border-gray-700 rounded-lg px-4 py-3 focus:border-green-500 focus:outline-none transition-colors text-white" placeholder="e.g. Eren Yeager" />
              </div>
              
              <div>
                <label className="block text-sm font-medium text-gray-400 mb-2 flex items-center gap-2"><ImageIcon size={14} /> Image URL (Optional)</label>
                <input type="text" value={newCharData.imageUrl} onChange={e => setNewCharData({...newCharData, imageUrl: e.target.value})} className="w-full bg-[#0d1117] border border-gray-700 rounded-lg px-4 py-3 focus:border-green-500 focus:outline-none transition-colors text-white" placeholder="https://..." />
                {newCharData.imageUrl && (
                    <div className="mt-3 w-full h-32 bg-gray-800 rounded-lg overflow-hidden flex items-center justify-center border border-gray-700">
                        <img src={newCharData.imageUrl} alt="Preview" className="h-full object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} />
                    </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-400 mb-2">Personality / Prompt</label>
                <textarea value={newCharData.description} onChange={e => setNewCharData({...newCharData, description: e.target.value})} className="w-full bg-[#0d1117] border border-gray-700 rounded-lg px-4 py-3 h-32 focus:border-green-500 focus:outline-none transition-colors resize-none text-white leading-relaxed" placeholder="Describe exactly how they should act." />
              </div>
            </div>
            <div className="p-6 border-t border-gray-700 flex gap-3">
              <button onClick={() => setIsCreatorOpen(false)} className="flex-1 py-3 rounded-xl font-medium text-gray-400 hover:bg-gray-800 transition-colors">Cancel</button>
              <button onClick={handleSaveCustomCharacter} disabled={!newCharData.name || !newCharData.description} className={`flex-1 py-3 text-white rounded-xl font-bold shadow-lg transition-all flex items-center justify-center gap-2 disabled:bg-gray-700 disabled:text-gray-500 ${editingCharId ? 'bg-yellow-600 hover:bg-yellow-500 shadow-yellow-900/20' : 'bg-green-600 hover:bg-green-500 shadow-green-900/20'}`}>
                <Save size={18} /> {editingCharId ? "Update Character" : "Save Character"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sidebar */}
      <div className={`fixed inset-y-0 left-0 z-40 w-80 bg-[#161b22] border-r border-gray-800 transform transition-transform duration-300 ease-in-out flex flex-col ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'} md:relative md:translate-x-0`}>
        <div className="p-4 border-b border-gray-800 space-y-4">
          <div className="flex justify-between items-center">
            <h1 className="text-xl font-bold bg-gradient-to-r from-indigo-400 to-purple-400 bg-clip-text text-transparent">OtakuVerse</h1>
            <div className="flex gap-2">
              <button onClick={() => setIsSettingsOpen(true)} className="p-2 hover:bg-gray-700 rounded-lg transition-colors text-gray-400 hover:text-white"><Settings size={20} /></button>
              <button onClick={() => setIsSidebarOpen(false)} className="md:hidden p-1 hover:bg-gray-700 rounded text-gray-400"><X size={20} /></button>
            </div>
          </div>
          
          <div className="relative group">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 group-focus-within:text-indigo-400" size={18} />
            <input 
              type="text" 
              placeholder="Search Anime World..." 
              value={searchQuery} 
              onChange={(e) => handleSearch(e.target.value)} 
              className="w-full bg-[#0b0e14] border border-gray-800 rounded-2xl pl-11 pr-4 py-3 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all placeholder-gray-600 text-gray-300 shadow-inner"
            />
            {isSearching && (
              <div className="absolute right-4 top-1/2 -translate-y-1/2">
                <Loader2 size={16} className="animate-spin text-indigo-500" />
              </div>
            )}
          </div>

          <button onClick={() => { setEditingCharId(null); setNewCharData({ name: '', description: '', imageUrl: '' }); setIsCreatorOpen(true); }} className="w-full flex items-center justify-center gap-2 bg-gray-800 hover:bg-gray-700 text-gray-200 py-2 rounded-lg text-sm font-medium border border-gray-700 transition-all group"><UserPlus size={16} className="text-green-500 group-hover:scale-110 transition-transform"/> Create Custom Character</button>
          
          <div className="flex p-1 bg-[#0b0e14] rounded-xl border border-gray-800 mt-2">
            <button onClick={() => setSidebarTab('explore')} className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm font-medium rounded-lg transition-all ${sidebarTab === 'explore' ? 'bg-gray-800 text-white shadow' : 'text-gray-500 hover:text-gray-300'}`}><Library size={16} /> Explore</button>
            <button onClick={() => setSidebarTab('chats')} className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm font-medium rounded-lg transition-all ${sidebarTab === 'chats' ? 'bg-gray-800 text-white shadow' : 'text-gray-500 hover:text-gray-300'}`}><MessageCircle size={16} /> Chats</button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 scrollbar-thin scrollbar-thumb-gray-800">
          {sidebarTab === 'explore' && (
            <>
                {searchQuery && (
                    <div className="mb-4 space-y-2 px-2">
                    <div className="text-xs font-semibold text-indigo-400 uppercase tracking-wider mb-2">Search Results</div>
                    {searchResults.length === 0 && !isSearching ? (
                        <div className="text-center py-8 text-sm text-gray-500">No results found.</div>
                    ) : (
                        searchResults.map((char) => (
                        <button key={char.mal_id} onClick={() => generateCharacterProfile(char)} className="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-indigo-900/20 border border-transparent hover:border-indigo-500/30 transition-all group text-left relative overflow-hidden">
                            <img src={char.images.jpg.image_url} alt={char.name} className="w-10 h-10 rounded-full object-cover border border-gray-700 bg-gray-800" />
                            <div className="flex-1 min-w-0 z-10">
                            <div className="font-medium text-sm truncate text-gray-200 group-hover:text-indigo-300">{char.name}</div>
                            <div className="text-xs text-gray-500 truncate flex items-center gap-1"><Plus size={10} className="inline" /><span> Add to Collection</span></div>
                            </div>
                        </button>
                        ))
                    )}
                    </div>
                )}

                {!searchQuery && (
                    <div className="space-y-6 animate-in fade-in duration-300">
                        {customCharacters.length > 0 && (
                            <div className="space-y-1">
                                <div className="px-3 py-1 text-xs font-bold text-pink-400 uppercase tracking-wider flex items-center gap-2"><PenTool size={12} /> My Custom Characters</div>
                                {customCharacters.map(char => (
                                    <button key={char.id} onClick={() => handleCharacterSelect(char)} className={`w-full flex items-center gap-3 p-3 rounded-xl transition-all relative group ${selectedChar?.id === char.id ? 'bg-gray-800 border border-pink-500/50 shadow-lg shadow-pink-900/20' : 'hover:bg-gray-800/50 border border-transparent'}`}>
                                    <div className={`w-10 h-10 rounded-full ${char.avatarColor} flex items-center justify-center text-white font-bold overflow-hidden`}>
                                        {char.imageUrl ? <img src={char.imageUrl} alt={char.name} className="w-full h-full object-cover"/> : char.name.charAt(0)}
                                    </div>
                                    <div className="text-left overflow-hidden flex-1">
                                        <div className="font-medium truncate">{char.name}</div>
                                        <div className="text-xs text-gray-500 truncate">Custom Personality</div>
                                    </div>
                                    <div className="absolute right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <div onClick={(e) => handleEditCharacter(char, e)} className="p-1.5 rounded-md hover:bg-yellow-500/20 text-yellow-400"><Edit size={14} /></div>
                                        <div onClick={(e) => deleteCharacter(char.id, e)} className="p-1.5 rounded-md hover:bg-red-500/20 text-red-400"><Trash2 size={14} /></div>
                                    </div>
                                    </button>
                                ))}
                            </div>
                        )}

                        {animeCharacters.length > 0 && (
                            <div className="space-y-1">
                                <div className="px-3 py-1 text-xs font-bold text-indigo-400 uppercase tracking-wider flex items-center gap-2"><Tv size={12} /> My Anime Collection</div>
                                {animeCharacters.map(char => (
                                    <button key={char.id} onClick={() => handleCharacterSelect(char)} className={`w-full flex items-center gap-3 p-3 rounded-xl transition-all relative group ${selectedChar?.id === char.id ? 'bg-gray-800 border border-indigo-500/50 shadow-lg shadow-indigo-900/20' : 'hover:bg-gray-800/50 border border-transparent'}`}>
                                        {char.imageUrl ? <img src={char.imageUrl} alt={char.name} className="w-10 h-10 rounded-full object-cover" /> : <div className={`w-10 h-10 rounded-full ${char.avatarColor} flex items-center justify-center text-white font-bold`}>{char.name.charAt(0)}</div>}
                                        <div className="text-left overflow-hidden flex-1">
                                            <div className="font-medium truncate">{char.name}</div>
                                            <div className="text-xs text-gray-500 truncate">{char.series}</div>
                                        </div>
                                        <div onClick={(e) => deleteCharacter(char.id, e)} className="absolute right-2 p-1.5 rounded-md hover:bg-red-500/20 text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"><Trash2 size={14} /></div>
                                    </button>
                                ))}
                            </div>
                        )}
                        
                        {animeCharacters.length === 0 && customCharacters.length === 0 && (
                             <div className="text-center py-10 text-gray-500 text-sm italic">
                                Use the search bar to find characters or create your own!
                             </div>
                        )}
                    </div>
                )}
            </>
          )}

          {sidebarTab === 'chats' && (
             <div className="space-y-1">
                {activeChats.length === 0 ? (
                    <div className="text-center py-10 text-gray-500 text-sm">
                        <MessageSquare size={32} className="mx-auto mb-2 opacity-50"/>
                        No active conversations.<br/>Select a character from Explore and say hello!
                    </div>
                ) : (
                    activeChats.map(char => (
                        <button key={char.id} onClick={() => handleCharacterSelect(char)} className={`w-full flex items-center gap-3 p-3 rounded-xl transition-all relative group ${selectedChar?.id === char.id ? 'bg-gray-800 border border-indigo-500/50 shadow-lg shadow-indigo-900/20' : 'hover:bg-gray-800/50 border border-transparent'}`}>
                            {char.imageUrl ? <img src={char.imageUrl} alt={char.name} className="w-10 h-10 rounded-full object-cover" /> : <div className={`w-10 h-10 rounded-full ${char.avatarColor} flex items-center justify-center text-white font-bold`}>{char.name.charAt(0)}</div>}
                            <div className="text-left overflow-hidden flex-1">
                            <div className="font-medium truncate">{char.name}</div>
                            <div className="text-xs text-gray-500 truncate">{char.series}</div>
                            </div>
                            <div onClick={(e) => deleteChat(char.id, e)} className="absolute right-2 p-1.5 rounded-md hover:bg-red-500/20 text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"><X size={14} /></div>
                        </button>
                    ))
                )}
             </div>
          )}
        </div>
        <div className="p-4 border-t border-gray-800 bg-[#161b22]"><div className="flex items-center gap-2 text-xs text-gray-500"><Info size={14} /><span>Powered by Jikan & Groq</span></div></div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col relative overflow-hidden">
        
        {!selectedChar ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center z-20 text-center p-6 bg-[#0f1117] overflow-hidden">
                <div className="absolute inset-0 z-0 grid grid-cols-2 md:grid-cols-3 opacity-60 pointer-events-none">
                    {HERO_IMAGES.map((img, i) => (
                        <div key={i} className="relative w-full h-full overflow-hidden">
                            <img src={img} alt="" className="w-full h-full object-cover blur-[2px] scale-110" />
                            <div className="absolute inset-0 bg-[#0f1117]/30"></div>
                        </div>
                    ))}
                </div>
                <div className="absolute inset-0 z-0 bg-[radial-gradient(circle_at_center,rgba(15,17,23,0.7)_0%,#0f1117_100%)]"></div>

                <div className="relative z-10 max-w-3xl flex flex-col items-center animate-in fade-in zoom-in duration-700">
                    <div className="mb-6 relative">
                       <Zap size={80} className="text-indigo-400 drop-shadow-[0_0_15px_rgba(129,140,248,0.5)]" />
                    </div>
                    
                    <h1 className="text-6xl md:text-7xl font-black text-transparent bg-clip-text bg-gradient-to-r from-pink-400 via-purple-400 to-indigo-400 mb-6 tracking-tight drop-shadow-2xl">
                        OtakuVerse
                    </h1>
                    
                    <p className="text-gray-300 text-lg md:text-xl mb-10 max-w-2xl leading-relaxed font-medium drop-shadow-md">
                        Immerse yourself in conversations with your favorite anime characters. <br className="hidden md:block"/>
                        From the <span className="text-green-400 font-bold">Hidden Leaf</span> to the <span className="text-blue-400 font-bold">Grand Line</span>, your story begins here.
                    </p>
                    
                    <div className="flex flex-col sm:flex-row gap-6 w-full max-w-lg">
                        <button 
                            onClick={() => { setSidebarTab('explore'); if (window.innerWidth < 768) setIsSidebarOpen(true); }}
                            className="flex-1 flex items-center justify-center gap-3 px-8 py-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-bold text-lg shadow-xl shadow-indigo-500/20 transition-all hover:scale-105 hover:-translate-y-1"
                        >
                            <Search size={22} />
                            Find Character
                        </button>
                        <button 
                            onClick={() => { setEditingCharId(null); setNewCharData({ name: '', description: '', imageUrl: '' }); setIsCreatorOpen(true); }}
                            className="flex-1 flex items-center justify-center gap-3 px-8 py-4 bg-[#1e232e] hover:bg-[#252b38] text-gray-100 rounded-2xl font-bold text-lg border border-gray-700 transition-all hover:scale-105 hover:-translate-y-1 shadow-xl"
                        >
                            <PenTool size={20} className="text-pink-500" />
                            Create Custom
                        </button>
                    </div>
                </div>
            </div>
        ) : (
            <>
                <div className="absolute inset-0 z-0 pointer-events-none">
                {selectedChar.imageUrl ? (
                    <div className="relative w-full h-full">
                    <img src={selectedChar.imageUrl} alt="Background" className="w-full h-full object-cover blur-sm opacity-40 scale-105 transform transition-all duration-700 ease-in-out"/>
                    <div className="absolute inset-0 bg-black/50" />
                    <div className="absolute inset-0 bg-gradient-to-b from-[#0f1117] via-transparent to-[#0f1117]" />
                    </div>
                ) : (
                    <div className={`w-full h-full ${selectedChar.avatarColor} opacity-10 blur-3xl`} />
                )}
                </div>

                {isGenerating && <div className="absolute inset-0 z-50 bg-[#0f1117]/80 backdrop-blur-sm flex flex-col items-center justify-center animate-in fade-in duration-300"><div className="bg-gray-900 p-8 rounded-2xl border border-indigo-500/30 shadow-2xl flex flex-col items-center max-w-sm text-center"><div className="relative w-16 h-16 mb-4"><div className="absolute inset-0 rounded-full border-4 border-indigo-500/20"></div><div className="absolute inset-0 rounded-full border-4 border-t-indigo-500 animate-spin"></div><Brain className="absolute inset-0 m-auto text-indigo-400 animate-pulse" size={24} /></div><h3 className="text-xl font-bold text-white mb-2">Analyzing Lore...</h3><p className="text-gray-400 text-sm">Generating personality matrix for Anime, Manga, and Light Novel timelines.</p></div></div>}

                <div className="h-20 border-b border-gray-800/50 bg-[#0f1117]/80 backdrop-blur-md flex items-center justify-between px-6 z-10">
                <div className="hidden md:block">
                    <h2 className="text-lg font-bold">{selectedChar.name}</h2>
                    <div className="flex items-center gap-2 text-xs text-green-400"><span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />Online</div>
                </div>

                <div className="flex items-center gap-3">
                    {!selectedChar.isCustom && (
                        <div className="flex bg-gray-900/80 backdrop-blur-sm rounded-lg p-1 border border-gray-700">
                        {(['anime', 'manga', 'ln'] as CanonMode[]).map((mode) => {
                            const isAvailable = selectedChar.availableModes.includes(mode);
                            return (
                            <button
                                key={mode}
                                onClick={() => isAvailable && setCanonMode(mode)}
                                disabled={!isAvailable}
                                className={`
                                flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all
                                ${canonMode === mode 
                                    ? 'bg-indigo-600 text-white shadow-lg' 
                                    : isAvailable 
                                    ? 'text-gray-400 hover:text-white hover:bg-gray-800/50' 
                                    : 'text-gray-600 cursor-not-allowed opacity-50'
                                }
                                `}
                                title={!isAvailable ? `No ${mode} content available for this character` : ""}
                            >
                                <ModeIcon mode={mode} />
                                {!isAvailable && <Lock size={12} className="text-gray-500"/>}
                                <span className="capitalize hidden sm:inline">{mode === 'ln' ? 'Light Novel' : mode}</span>
                            </button>
                            );
                        })}
                        </div>
                    )}
                    {selectedChar.isCustom && <div className="bg-gray-800/50 px-4 py-2 rounded-lg border border-gray-700 text-sm text-gray-400 flex items-center gap-2"><UserPlus size={16} className="text-green-500"/>Custom Character Mode</div>}
                    
                    <button 
                        onClick={handleResetChat} 
                        className="p-2 hover:bg-red-500/20 text-gray-400 hover:text-red-400 rounded-lg transition-colors border border-transparent hover:border-red-500/30"
                        title="Reset Conversation"
                    >
                        <RotateCcw size={18} />
                    </button>
                </div>
                </div>

                <div className="bg-[#0f1117]/60 backdrop-blur-sm px-6 py-2 border-b border-gray-800/50 flex flex-wrap gap-4 text-xs z-10">
                {!selectedChar.isCustom ? (
                    <>
                    <div className="flex items-center gap-2 text-indigo-300"><Brain size={14} /><span className="opacity-70">Knowledge:</span><span className="font-medium">{selectedChar.modes[canonMode].knowledge}</span></div>
                    <div className="flex items-center gap-2 text-pink-300"><Sparkles size={14} /><span className="opacity-70">Power Level:</span><span className="font-medium">{selectedChar.modes[canonMode].power}</span></div>
                    {canonMode === 'ln' && <div className="flex items-center gap-2 text-yellow-500 ml-auto animate-pulse"><ShieldAlert size={14} /><span>Spoilers Enabled</span></div>}
                    </>
                ) : (
                    <div className="flex items-center gap-2 text-gray-400 w-full justify-center"><Info size={14} /><span>This character acts based on your custom prompt.</span></div>
                )}
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-6 scrollbar-thin scrollbar-thumb-gray-700 scrollbar-track-transparent relative z-10">
                {currentMessages.map((msg) => {
                    const isUser = msg.role === 'user';
                    return (
                    <div key={msg.id} className={`flex gap-4 ${isUser ? 'justify-end' : 'justify-start'} animate-in fade-in slide-in-from-bottom-2 duration-300`}>
                        {!isUser && (
                        <div className="flex-shrink-0">
                            {selectedChar.imageUrl ? <img src={selectedChar.imageUrl} alt={selectedChar.name} className="w-8 h-8 rounded-full object-cover shadow-lg border border-gray-700/50" /> : <div className={`w-8 h-8 rounded-full ${selectedChar.avatarColor} flex items-center justify-center text-xs font-bold`}>{selectedChar.name.charAt(0)}</div>}
                        </div>
                        )}
                        <div className={`max-w-[80%] sm:max-w-[60%] space-y-1`}>
                        {!isUser && !selectedChar.isCustom && <div className="flex items-center gap-2 text-xs text-gray-400/80 ml-1"><span>{selectedChar.name}</span><span className="bg-gray-800/50 px-1 rounded text-[10px] uppercase border border-gray-700/50">{msg.mode}</span></div>}
                        <div 
                            className={`p-3.5 rounded-2xl text-sm leading-relaxed shadow-lg backdrop-blur-sm ${
                            isUser 
                                ? 'bg-indigo-600/90 text-white rounded-tr-none' 
                                : 'bg-[#1e232e]/80 text-gray-200 border border-gray-700/50 rounded-tl-none'
                            }`}
                        >
                            {msg.shouldAnimate ? (
                                <Typewriter 
                                    text={msg.content} 
                                    onComplete={() => handleAnimationComplete(selectedChar.id, msg.id)} 
                                    onUpdate={scrollToBottom} 
                                />
                            ) : (
                                renderMessageContent(msg.content)
                            )}
                        </div>
                        </div>
                    </div>
                    );
                })}
                {isTyping && <div className="flex gap-4 animate-pulse"><div className="w-8 h-8 rounded-full bg-gray-800"></div><div className="bg-gray-800/50 p-3 rounded-2xl w-24 h-10"></div></div>}
                <div ref={messagesEndRef} />
                </div>

                <div className="p-4 bg-[#0f1117]/90 backdrop-blur-lg border-t border-gray-800/50 relative z-10">
                <div className="max-w-4xl mx-auto relative flex items-center gap-2">
                    <input type="text" value={inputValue} onChange={(e) => setInputValue(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()} placeholder={selectedChar.isCustom ? `Message ${selectedChar.name}...` : `Message ${selectedChar.name} (${canonMode} version)...`} className="flex-1 bg-gray-800/50 border border-gray-700/50 text-white rounded-xl px-4 py-3.5 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all placeholder-gray-500 backdrop-blur-sm"/>
                    <button onClick={handleSendMessage} disabled={isTyping} className="p-3.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition-colors shadow-lg shadow-indigo-600/20 disabled:opacity-50"><Send size={20} /></button>
                </div>
                <div className="text-center mt-2 text-xs flex justify-center items-center gap-3 text-gray-500">
                    {apiKey ? (
                         <span className="text-green-500 flex items-center gap-1"><Sparkles size={10}/> Pro Mode (OpenRouter)</span>
                    ) : (
                         <span className="text-indigo-400 flex items-center gap-1"><Battery size={10}/> Free Daily Limit: {messageCount}/{FREE_MESSAGE_LIMIT}</span>
                    )}
                </div>
                </div>
            </>
        )}
      </div>
    </div>
  );
}