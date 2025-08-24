"use client";

import { useState, useRef, useEffect } from "react";
import { Message, JudgeStreamEvent } from "@/lib/types";
import { fetchJudgmentStream } from "@/lib/api";
import { marked } from "marked";

// Define Source type if not imported
type Source = {
  title: string;
  url?: string;
};

// Simple function to convert basic markdown to HTML
const markdownToHtml = (markdown: string) => {
  marked.setOptions({ breaks: true, gfm: true });
  const html = marked(markdown);
  return { __html: html };
};

// --- Custom Hook for Chat Logic ---
function useChat() {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentAgent, setCurrentAgent] = useState<string | null>(null);
  const [folderPath, setFolderPath] = useState<string>("");
  const [showFolderModal, setShowFolderModal] = useState(false);
  const messageIdRef = useRef(1);
  const cancelStreamRef = useRef<(() => void) | null>(null);
  const activeAssistantIdRef = useRef<string | null>(null);

  const generateId = () => {
    messageIdRef.current += 1;
    return messageIdRef.current.toString();
  };

  const updateActiveAssistant = (
    updater: (m: Message) => Message | void
  ) => {
    const id = activeAssistantIdRef.current;
    if (!id) return;
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== id) return m;
        const copy = { ...m };
        const next = updater(copy);
        return next ? next : copy;
      })
    );
  };

  const handleStop = () => {
    if (cancelStreamRef.current) {
      cancelStreamRef.current();
      setIsLoading(false);
      setCurrentAgent(null);
    }
  };

  const handleSubmit = async (messageContent: string) => {
    if (!messageContent.trim() || isLoading) return;

    const userMessage: Message = {
      id: generateId(),
      type: "user",
      content: messageContent,
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setIsLoading(true);
    setError(null);
    setCurrentAgent(null);

    // Create the assistant placeholder as part of `messages`
    const assistantId = generateId();
    const assistantMessage: Message = {
      id: assistantId,
      type: "assistant",
      content: "",
      answer1: "",
      answer2: "",
      answer3: "",
      judgment: "",
      sources: [],
      sources1: [],
      sources2: [],
      sources3: [],
    };
    activeAssistantIdRef.current = assistantId;
    setMessages((prev) => [...prev, assistantMessage]);

    const onEvent = (event: JudgeStreamEvent) => {
      switch (event.type) {
        case "answer1_start":
          setCurrentAgent("Global Context Agent");
          break;
        case "answer1":
          updateActiveAssistant((m) => {
            m.answer1 = (m.answer1 || "") + event.content;
          });
          break;
        case "answer1_complete":
          updateActiveAssistant((m) => {
            m.sources1 = event.sources || [];
          });
          break;

        case "answer2_start":
          setCurrentAgent("Base LLM Knowledge Agent");
          break;
        case "answer2":
          updateActiveAssistant((m) => {
            m.answer2 = (m.answer2 || "") + event.content;
          });
          break;
        case "answer2_complete":
          updateActiveAssistant((m) => {
            m.sources2 = event.sources || [];
          });
          break;

        case "answer3_start":
          setCurrentAgent("Local File Agent");
          break;
        case "answer3":
          updateActiveAssistant((m) => {
            m.answer3 = (m.answer3 || "") + event.content;
          });
          break;
        case "answer3_complete":
          updateActiveAssistant((m) => {
            m.sources3 = event.sources || [];
          });
          break;

        case "judgment_start":
          setCurrentAgent("Final Response");
          break;
        case "judgment":
          updateActiveAssistant((m) => {
            m.judgment = (m.judgment || "") + event.content;
          });
          break;

        case "complete":
          setIsLoading(false);
          setCurrentAgent(null);
          // Do NOT append a new message. The placeholder already holds final content.
          break;
      }
    };

    try {
      const cancel = await fetchJudgmentStream(
        messageContent,
        onEvent,
        () => {
          // On cancel, just stop streaming. Keep whatever content is in the existing assistant bubble.
          setIsLoading(false);
          setCurrentAgent(null);
        }
      );
      cancelStreamRef.current = cancel;
    } catch (err) {
      console.error(err);
      setError("Error: Could not fetch streaming response. Please try again.");
      setIsLoading(false);
      setCurrentAgent(null);
      // Keep partial assistant content already in messages.
    }
  };

  return {
    input,
    setInput,
    messages,
    isLoading,
    error,
    currentAgent,
    folderPath,
    setFolderPath,
    showFolderModal,
    setShowFolderModal,
    handleSubmit,
    handleStop,
  };
}

// --- File/Folder Picker Modal Component ---
const FilePickerModal = ({ 
  isOpen, 
  onClose, 
  folderPath, 
  setFolderPath 
}: {
  isOpen: boolean;
  onClose: () => void;
  folderPath: string;
  setFolderPath: (path: string) => void;
}) => {
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [selectionMode, setSelectionMode] = useState<'folder' | 'files'>('folder');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFolderSelect = () => {
    if (folderInputRef.current) {
      folderInputRef.current.click();
    }
  };

  const handleFileSelect = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleFolderChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files && files.length > 0) {
      // Get the common path from the first file
      const firstFile = files[0];
      const pathParts = firstFile.webkitRelativePath.split('/');
      const folderName = pathParts[0];
      setFolderPath(folderName);
      setSelectedFiles([`${folderName}/ (${files.length} files)`]);
    }
  };

  const handleFilesChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files) {
      const fileNames = Array.from(files).map(file => file.name);
      setSelectedFiles(fileNames);
      setFolderPath(fileNames.join(', '));
    }
  };

  const handleSave = () => {
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg p-6 w-[500px] max-w-[90vw]">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-semibold text-gray-800">Select Files or Folder</h2>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-700 transition-colors"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Selection Mode Toggle */}
        <div className="mb-4">
          <div className="flex gap-2 mb-3">
            <button
              onClick={() => setSelectionMode('folder')}
              className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                selectionMode === 'folder'
                  ? 'bg-blue-100 text-blue-700 border border-blue-300'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Select Folder
            </button>
            <button
              onClick={() => setSelectionMode('files')}
              className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                selectionMode === 'files'
                  ? 'bg-blue-100 text-blue-700 border border-blue-300'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Select Files
            </button>
          </div>
        </div>

        {/* File/Folder Selection Area */}
        <div className="mb-4">
          {selectionMode === 'folder' ? (
            <div>
              <p className="text-sm text-gray-600 mb-3">
                Select a folder to include all files within it:
              </p>
              <button
                onClick={handleFolderSelect}
                className="w-full p-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-blue-400 hover:bg-blue-50 transition-colors flex items-center justify-center gap-2"
              >
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                </svg>
                <span className="text-gray-700">Click to select folder</span>
              </button>
              <input
                ref={folderInputRef}
                type="file"
               
                multiple
                onChange={handleFolderChange}
                style={{ display: 'none' }}
              />
            </div>
          ) : (
            <div>
              <p className="text-sm text-gray-600 mb-3">
                Select individual files to include:
              </p>
              <button
                onClick={handleFileSelect}
                className="w-full p-4 border-2 border-dashed border-gray-300 rounded-lg hover:border-blue-400 hover:bg-blue-50 transition-colors flex items-center justify-center gap-2"
              >
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                  <polyline points="14,2 14,8 20,8"/>
                </svg>
                <span className="text-gray-700">Click to select files</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={handleFilesChange}
                style={{ display: 'none' }}
              />
            </div>
          )}
        </div>

        {/* Selected Files Display */}
        {selectedFiles.length > 0 && (
          <div className="mb-4 p-3 bg-gray-50 rounded-lg max-h-32 overflow-y-auto">
            <h4 className="text-sm font-medium text-gray-700 mb-2">Selected:</h4>
            <ul className="space-y-1">
              {selectedFiles.map((file, index) => (
                <li key={index} className="text-sm text-gray-600 flex items-center gap-2">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    {selectionMode === 'folder' ? (
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                    ) : (
                      <>
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                        <polyline points="14,2 14,8 20,8"/>
                      </>
                    )}
                  </svg>
                  <span className="truncate">{file}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex gap-3 justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 text-gray-600 hover:text-gray-800 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={selectedFiles.length === 0}
            className="px-4 py-2 bg-blue-500 text-white rounded-md hover:bg-blue-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Save Selection
          </button>
        </div>
      </div>
    </div>
  );
};

// --- MessageBubble Component for cleaner rendering ---
const MessageBubble = ({ msg }: { msg: Message }) => {
  const isUser = msg.type === "user";

  const renderSources = (sources: Source[] | undefined) => {
    if (!sources || sources.length === 0) return null;
    return (
      <div className="mt-3 pt-3 border-t border-gray-200">
        <h4 className="font-semibold text-sm text-gray-600 mb-2">Sources:</h4>
        <ul className="space-y-1">
          {sources.map((source, i) => (
            <li key={i}>
              {source.url && source.url !== "#" ? (
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:text-blue-800 underline text-sm"
                >
                  {source.title}
                </a>
              ) : (
                <span className="text-gray-600 text-sm">{source.title}</span>
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"} mb-4`}>
      <div
        className={`max-w-[80%] p-4 rounded-lg ${
          isUser
            ? "bg-blue-500 text-white"
            : "bg-white border border-gray-200 shadow-sm"
        }`}
      >
        {isUser ? (
          <div>{msg.content}</div>
        ) : (
          <div className="space-y-4">
            {msg.answer1 && (
              <div>
                <h3 className="font-semibold text-blue-600 mb-2">
                  Global Context Agent:
                </h3>
                <div
                  className="prose prose-sm max-w-none"
                  dangerouslySetInnerHTML={markdownToHtml(msg.answer1)}
                />
                {renderSources(msg.sources1)}
              </div>
            )}

            {msg.answer2 && (
              <div>
                <h3 className="font-semibold text-green-600 mb-2">
                  Base LLM Knowledge Agent:
                </h3>
                <div
                  className="prose prose-sm max-w-none"
                  dangerouslySetInnerHTML={markdownToHtml(msg.answer2)}
                />
                {renderSources(msg.sources2)}
              </div>
            )}

            {msg.answer3 && (
              <div>
                <h3 className="font-semibold text-purple-600 mb-2">
                  Local File Agent:
                </h3>
                <div
                  className="prose prose-sm max-w-none"
                  dangerouslySetInnerHTML={markdownToHtml(msg.answer3)}
                />
                {renderSources(msg.sources3)}
              </div>
            )}

            {msg.judgment && (
              <div className="border-t border-gray-200 pt-4">
                <h3 className="font-semibold text-orange-600 mb-2">
                  Final Response:
                </h3>
                <div
                  className="prose prose-sm max-w-none"
                  dangerouslySetInnerHTML={markdownToHtml(msg.judgment)}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// --- Header Component ---
const Header = ({ folderPath }: { folderPath: string }) => (
  <div className="w-full h-16 bg-white flex items-center justify-between p-4 shadow-lg sticky top-0 z-10">
    <div className="flex items-center gap-4">
      <h1 className="text-2xl font-bold text-gray-800">Cognify Agent</h1>
      {folderPath && (
        <div className="hidden md:flex items-center gap-2 px-3 py-1 bg-green-100 text-green-800 rounded-full text-sm">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
          </svg>
          <span className="max-w-40 truncate">{folderPath}</span>
        </div>
      )}
    </div>
    <div className="flex items-center gap-2">
      <button className="p-2 rounded-full text-gray-800 hover:bg-gray-200 transition-colors duration-200">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 16a2 2 0 0 0 2-2v-2a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2z" />
          <path d="M17 12a5 5 0 0 0-5-5h-2a5 5 0 0 0-5 5v2a5 5 0 0 0 5 5h2a5 5 0 0 0 5-5z" />
          <path d="M12 2V5" />
          <path d="M12 19V22" />
        </svg>
      </button>
    </div>
  </div>
);

// --- Sidebar Component ---
const Sidebar = () => (
  <div className="hidden md:flex flex-col w-64 bg-gray-200 p-4 border-r border-gray-300">
    <button className="flex items-center gap-2 p-2 rounded-xl text-gray-800 border border-gray-400 hover:bg-gray-300 transition-colors duration-200">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 5v14M5 12h14" />
      </svg>
      New Chat
    </button>
    <div className="flex-1 overflow-y-auto mt-4 space-y-2">
      <div className="p-2 rounded-lg hover:bg-gray-300 transition-colors duration-200 cursor-pointer text-gray-800">
        Example Chat 1
      </div>
      <div className="p-2 rounded-lg hover:bg-gray-300 transition-colors duration-200 cursor-pointer text-gray-800">
        Example Chat 2
      </div>
    </div>
  </div>
);

// --- Main Chat Component ---
export default function Chat() {
  const {
    input,
    setInput,
    messages,
    isLoading,
    error,
    currentAgent,
    folderPath,
    setFolderPath,
    showFolderModal,
    setShowFolderModal,
    handleSubmit,
    handleStop,
  } = useChat();
  const chatEndRef = useRef<HTMLDivElement>(null);

//   useEffect(() => {
//     chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
//   }, [messages]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(input);
    }
  };

  return (
    <div className="flex h-screen bg-gray-100 text-gray-800 font-sans">
      <style>
        {`
          @keyframes fadeIn {
            from { opacity: 0; transform: translateY(10px); }
            to { opacity: 1; transform: translateY(0); }
          }
          .animate-fadeIn { animation: fadeIn 0.5s ease-out; }
          @keyframes typing { from { width: 0; } to { width: 100%; } }
          .typing-dots::after { content: '...'; animation: typing 1.5s steps(3, end) infinite; }
        `}
      </style>

      <Sidebar />

      <div className="flex-1 flex flex-col">
        <Header folderPath={folderPath} />
        <div className="flex-1 overflow-y-auto flex flex-col gap-4 p-4 max-w-4xl mx-auto w-full">
          {messages.map((msg) => (
            <MessageBubble key={msg.id} msg={msg} />
          ))}

          {isLoading && (
            <div className="self-start bg-gray-200 text-gray-600 p-4 rounded-xl shadow-md max-w-3xl animate-fadeIn flex flex-col items-start">
              <span className="typing-dots">Thinking</span>
              {currentAgent && (
                <span className="mt-2 text-sm text-gray-500">
                  Current Agent: {currentAgent}
                </span>
              )}
              <button
                onClick={handleStop}
                className="mt-2 text-sm text-red-600 hover:text-red-800 transition-colors duration-200"
              >
                Stop
              </button>
            </div>
          )}

          {error && (
            <div className="self-start bg-red-200 text-red-800 p-4 rounded-xl shadow-md max-w-3xl animate-fadeIn">
              {error}
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <div className="relative p-4 bg-gray-100">
          <div className="flex items-center gap-3 w-full max-w-4xl mx-auto p-3 bg-gray-200 rounded-xl shadow-lg">
            <button
              onClick={() => setShowFolderModal(true)}
              className="p-2 rounded-full text-gray-600 hover:text-gray-800 hover:bg-gray-300 transition-colors duration-200 flex-shrink-0"
              title="Attach files or folder"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Send a message..."
              className="flex-1 bg-transparent border-none focus:outline-none resize-none overflow-hidden h-12 py-3 text-gray-800"
              rows={1}
              disabled={isLoading}
            />
            <button
              onClick={() => handleSubmit(input)}
              disabled={!input.trim() || isLoading}
              className="p-2 rounded-full bg-blue-500 text-white disabled:opacity-50 disabled:cursor-not-allowed hover:bg-blue-600 transition-colors duration-200 flex-shrink-0"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m22 2-7 19-3-8-2-2-8-3 19-7z" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <FilePickerModal
        isOpen={showFolderModal}
        onClose={() => setShowFolderModal(false)}
        folderPath={folderPath}
        setFolderPath={setFolderPath}
      />
    </div>
  );
}