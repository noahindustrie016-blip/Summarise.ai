/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  FileText, 
  Upload, 
  Download, 
  History, 
  LogOut, 
  User as UserIcon, 
  CheckCircle2, 
  Loader2, 
  ChevronRight, 
  ArrowRight,
  FileDown,
  Edit3,
  Copy,
  Plus,
  Trash2,
  Menu,
  X,
  Sparkles,
  Zap,
  Shield,
  Globe
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useDropzone } from 'react-dropzone';
import { GoogleGenAI, Type } from "@google/genai";
import { onAuthStateChanged, User } from 'firebase/auth';
import { 
  collection, 
  addDoc, 
  query, 
  where, 
  orderBy, 
  limit,
  onSnapshot, 
  serverTimestamp,
  deleteDoc,
  doc,
  getDocFromServer
} from 'firebase/firestore';
import * as pdfjs from 'pdfjs-dist';
import mammoth from 'mammoth';
import { jsPDF } from 'jspdf';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import ReactMarkdown from 'react-markdown';

import { auth, db, signInWithGoogle, logOut } from './firebase';
import { cn } from './lib/utils';

// Set up PDF.js worker
pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.js`;

// --- Types ---

interface Summary {
  id: string;
  userId: string;
  fileName: string;
  originalText: string;
  summaryText: string;
  summaryType: 'short' | 'detailed' | 'bullet';
  summaryLength: 'short' | 'medium' | 'long';
  createdAt: any;
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean, error: any }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      let errorMessage = "Something went wrong.";
      try {
        const parsed = JSON.parse(this.state.error.message);
        if (parsed.error) errorMessage = `Database Error: ${parsed.error}`;
      } catch (e) {
        errorMessage = this.state.error.message || errorMessage;
      }

      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50">
          <div className="glass-card p-8 rounded-3xl max-w-md w-full text-center">
            <div className="w-16 h-16 bg-red-100 text-red-600 rounded-2xl flex items-center justify-center mx-auto mb-6">
              <Shield size={32} />
            </div>
            <h2 className="text-2xl font-bold mb-4">Application Error</h2>
            <p className="text-slate-600 mb-8">{errorMessage}</p>
            <button 
              onClick={() => window.location.reload()}
              className="w-full py-4 gradient-bg text-white rounded-2xl font-bold shadow-lg"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// --- Components ---

const Navbar = ({ user, onSignIn, onSignOut, onShowHistory }: { 
  user: User | null, 
  onSignIn: () => void, 
  onSignOut: () => void,
  onShowHistory: () => void
}) => {
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 10);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <nav className={cn(
      "fixed top-0 left-0 right-0 z-50 transition-all duration-300 px-6 py-4",
      isScrolled ? "bg-white/80 backdrop-blur-md shadow-sm" : "bg-transparent"
    )}>
      <div className="max-w-7xl mx-auto flex items-center justify-between">
        <div className="flex items-center gap-2 cursor-pointer" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
          <div className="w-10 h-10 gradient-bg rounded-xl flex items-center justify-center text-white shadow-lg">
            <FileText size={24} />
          </div>
          <span className="text-2xl font-display font-bold tracking-tight">
            summarise<span className="gradient-text">.ai</span>
          </span>
        </div>

        <div className="hidden md:flex items-center gap-8">
          <a href="#features" className="text-slate-600 hover:text-primary transition-colors font-medium">Features</a>
          <a href="#how-it-works" className="text-slate-600 hover:text-primary transition-colors font-medium">How it works</a>
          {user && (
            <button 
              onClick={onShowHistory}
              className="text-slate-600 hover:text-primary transition-colors font-medium flex items-center gap-2"
            >
              <History size={18} />
              History
            </button>
          )}
        </div>

        <div className="flex items-center gap-4">
          {user ? (
            <div className="flex items-center gap-4">
              <div className="hidden sm:flex flex-col items-end">
                <span className="text-sm font-semibold">{user.displayName}</span>
                <span className="text-xs text-slate-500">{user.email}</span>
              </div>
              <button 
                onClick={onSignOut}
                className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-600"
                title="Sign Out"
              >
                <LogOut size={20} />
              </button>
            </div>
          ) : (
            <button 
              onClick={onSignIn}
              className="px-6 py-2.5 gradient-bg text-white rounded-full font-semibold shadow-lg hover:shadow-primary/25 hover:-translate-y-0.5 transition-all"
            >
              Get Started
            </button>
          )}
        </div>
      </div>
    </nav>
  );
};

const Hero = ({ onGetStarted }: { onGetStarted: () => void }) => {
  return (
    <section className="pt-32 pb-20 px-6 relative overflow-hidden">
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-full -z-10 opacity-10 pointer-events-none">
        <div className="absolute top-20 left-10 w-64 h-64 bg-primary rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-20 right-10 w-96 h-96 bg-secondary rounded-full blur-3xl animate-pulse delay-1000" />
      </div>

      <div className="max-w-4xl mx-auto text-center">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
        >
          <span className="inline-block px-4 py-1.5 rounded-full bg-primary/10 text-primary text-sm font-bold mb-6 tracking-wide uppercase">
            AI-Powered Document Summarization
          </span>
          <h1 className="text-5xl md:text-7xl font-display font-black leading-tight mb-8">
            Summarize smarter, <br />
            <span className="gradient-text">not harder.</span>
          </h1>
          <p className="text-xl text-slate-600 mb-12 max-w-2xl mx-auto leading-relaxed">
            Turn long PDFs, Word documents, and text files into clear, concise summaries in seconds. Designed for students, researchers, and lifelong learners.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <button 
              onClick={onGetStarted}
              className="w-full sm:w-auto px-8 py-4 gradient-bg text-white rounded-2xl font-bold text-lg shadow-xl shadow-primary/20 hover:shadow-primary/40 hover:-translate-y-1 transition-all flex items-center justify-center gap-2"
            >
              Upload Document <ArrowRight size={20} />
            </button>
            <button className="w-full sm:w-auto px-8 py-4 bg-white text-slate-900 border border-slate-200 rounded-2xl font-bold text-lg hover:bg-slate-50 transition-all">
              See Examples
            </button>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8, delay: 0.2 }}
          className="mt-20 relative"
        >
          <div className="glass-card rounded-3xl p-4 md:p-8 max-w-5xl mx-auto">
            <div className="flex items-center gap-2 mb-6 border-b border-slate-100 pb-4">
              <div className="flex gap-1.5">
                <div className="w-3 h-3 rounded-full bg-red-400" />
                <div className="w-3 h-3 rounded-full bg-yellow-400" />
                <div className="w-3 h-3 rounded-full bg-green-400" />
              </div>
              <div className="flex-1 text-center text-xs font-medium text-slate-400">summarise-ai-preview.pdf</div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-left">
              <div className="space-y-4">
                <div className="h-4 w-3/4 bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-full bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-5/6 bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-full bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-2/3 bg-slate-100 rounded animate-pulse" />
              </div>
              <div className="space-y-4 border-l border-slate-100 pl-8">
                <div className="flex items-center gap-2 text-primary font-bold text-sm">
                  <Sparkles size={16} /> AI Summary
                </div>
                <div className="h-4 w-full bg-primary/5 rounded" />
                <div className="h-4 w-full bg-primary/5 rounded" />
                <div className="h-4 w-3/4 bg-primary/5 rounded" />
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
};

const Features = () => {
  const features = [
    {
      icon: <Zap className="text-amber-500" />,
      title: "Instant Results",
      description: "Get accurate summaries in seconds, no matter how long your document is."
    },
    {
      icon: <Shield className="text-blue-500" />,
      title: "Secure & Private",
      description: "Your documents are processed securely and automatically deleted after use."
    },
    {
      icon: <Globe className="text-purple-500" />,
      title: "Multi-Format Support",
      description: "Upload PDFs, Word documents, or plain text files with ease."
    }
  ];

  return (
    <section id="features" className="py-20 px-6 bg-slate-50">
      <div className="max-w-7xl mx-auto">
        <div className="text-center mb-16">
          <h2 className="text-4xl font-display font-bold mb-4">Why choose summarise.ai?</h2>
          <p className="text-slate-600 max-w-2xl mx-auto">Built for the modern student who values time and efficiency.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {features.map((f, i) => (
            <motion.div 
              key={i}
              whileHover={{ y: -5 }}
              className="bg-white p-8 rounded-3xl shadow-sm border border-slate-100"
            >
              <div className="w-12 h-12 rounded-2xl bg-slate-50 flex items-center justify-center mb-6">
                {f.icon}
              </div>
              <h3 className="text-xl font-bold mb-3">{f.title}</h3>
              <p className="text-slate-600 leading-relaxed">{f.description}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
};

const FileUploader = ({ onFileProcessed, isProcessing }: { 
  onFileProcessed: (text: string, fileName: string) => void,
  isProcessing: boolean
}) => {
  const [error, setError] = useState<string | null>(null);

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    const file = acceptedFiles[0];
    if (!file) return;

    if (file.size > 20 * 1024 * 1024) {
      setError("File is too large. Maximum size is 20MB.");
      return;
    }

    setError(null);
    try {
      let text = "";
      if (file.type === 'application/pdf') {
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
        let fullText = "";
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const content = await page.getTextContent();
          fullText += content.items.map((item: any) => item.str).join(" ") + "\n";
        }
        text = fullText;
      } else if (file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer });
        text = result.value;
      } else if (file.type === 'text/plain') {
        text = await file.text();
      } else {
        setError("Unsupported file format. Please upload PDF, DOCX, or TXT.");
        return;
      }

      if (!text.trim()) {
        setError("Could not extract text from this file. It might be empty or image-based.");
        return;
      }

      onFileProcessed(text, file.name);
    } catch (err) {
      console.error(err);
      setError("Error processing file. Please try again.");
    }
  }, [onFileProcessed]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ 
    onDrop,
    accept: {
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      'text/plain': ['.txt']
    },
    multiple: false,
    disabled: isProcessing
  });

  return (
    <div className="w-full max-w-2xl mx-auto">
      <div 
        {...getRootProps()} 
        className={cn(
          "relative group cursor-pointer transition-all duration-300",
          "border-2 border-dashed rounded-[2rem] p-12 text-center",
          isDragActive ? "border-primary bg-primary/5 scale-[1.02]" : "border-slate-200 hover:border-primary/50 hover:bg-slate-50",
          isProcessing && "opacity-50 cursor-not-allowed"
        )}
      >
        <input {...getInputProps()} />
        <div className="flex flex-col items-center">
          <div className={cn(
            "w-20 h-20 rounded-3xl flex items-center justify-center mb-6 transition-all duration-300",
            isDragActive ? "bg-primary text-white scale-110" : "bg-slate-100 text-slate-400 group-hover:bg-primary/10 group-hover:text-primary"
          )}>
            {isProcessing ? <Loader2 className="animate-spin" size={40} /> : <Upload size={40} />}
          </div>
          <h3 className="text-2xl font-bold mb-2">
            {isDragActive ? "Drop it here!" : "Upload your document"}
          </h3>
          <p className="text-slate-500 mb-8 max-w-sm mx-auto">
            Drag and drop your PDF, Word, or TXT file here, or click to browse.
          </p>
          <div className="flex items-center gap-4 text-xs font-bold text-slate-400 uppercase tracking-widest">
            <span>PDF</span>
            <div className="w-1 h-1 rounded-full bg-slate-300" />
            <span>DOCX</span>
            <div className="w-1 h-1 rounded-full bg-slate-300" />
            <span>TXT</span>
          </div>
        </div>
      </div>
      {error && (
        <motion.p 
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 text-center text-red-500 font-medium"
        >
          {error}
        </motion.p>
      )}
    </div>
  );
};

const SummaryResult = ({ 
  summary, 
  originalText,
  onReset,
  onUpdateSummary
}: { 
  summary: Partial<Summary>, 
  originalText: string,
  onReset: () => void,
  onUpdateSummary: (text: string) => void
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editedText, setEditedText] = useState(summary.summaryText || "");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setEditedText(summary.summaryText || "");
  }, [summary.summaryText]);

  const handleCopy = () => {
    navigator.clipboard.writeText(editedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadTXT = () => {
    const blob = new Blob([editedText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `summary-${summary.fileName || 'document'}.txt`;
    a.click();
  };

  const downloadPDF = () => {
    const doc = new jsPDF();
    const splitText = doc.splitTextToSize(editedText, 180);
    doc.text(splitText, 15, 20);
    doc.save(`summary-${summary.fileName || 'document'}.pdf`);
  };

  const downloadDOCX = async () => {
    const doc = new Document({
      sections: [{
        properties: {},
        children: [
          new Paragraph({
            children: [
              new TextRun(editedText),
            ],
          }),
        ],
      }],
    });

    const blob = await Packer.toBlob(doc);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `summary-${summary.fileName || 'document'}.docx`;
    a.click();
  };

  return (
    <div className="max-w-7xl mx-auto px-6 py-12">
      <div className="flex flex-col md:flex-row gap-8">
        {/* Left: Original Preview (Simplified) */}
        <div className="w-full md:w-1/3 space-y-6">
          <div className="glass-card rounded-3xl p-6">
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
              <FileText size={20} className="text-slate-400" />
              Original Document
            </h3>
            <div className="bg-slate-50 rounded-2xl p-4 h-96 overflow-y-auto text-sm text-slate-600 leading-relaxed scrollbar-hide">
              {originalText}
            </div>
          </div>
          <button 
            onClick={onReset}
            className="w-full py-4 bg-slate-100 text-slate-600 rounded-2xl font-bold hover:bg-slate-200 transition-all flex items-center justify-center gap-2"
          >
            <Plus size={20} /> Summarize Another
          </button>
        </div>

        {/* Right: Summary Result */}
        <div className="flex-1 space-y-6">
          <div className="glass-card rounded-3xl p-8 relative">
            <div className="flex items-center justify-between mb-8">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Sparkles size={20} />
                </div>
                <div>
                  <h2 className="text-2xl font-bold">AI Summary</h2>
                  <p className="text-sm text-slate-500">{summary.fileName}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button 
                  onClick={() => setIsEditing(!isEditing)}
                  className={cn(
                    "p-2.5 rounded-xl transition-all",
                    isEditing ? "bg-primary text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  )}
                  title="Edit Summary"
                >
                  <Edit3 size={20} />
                </button>
                <button 
                  onClick={handleCopy}
                  className="p-2.5 bg-slate-100 text-slate-600 rounded-xl hover:bg-slate-200 transition-all"
                  title="Copy to Clipboard"
                >
                  {copied ? <CheckCircle2 size={20} className="text-green-500" /> : <Copy size={20} />}
                </button>
              </div>
            </div>

            <div className="min-h-[400px]">
              {isEditing ? (
                <textarea 
                  value={editedText}
                  onChange={(e) => setEditedText(e.target.value)}
                  className="w-full h-[400px] p-6 bg-slate-50 rounded-2xl border-2 border-primary/20 focus:border-primary outline-none text-slate-700 leading-relaxed resize-none font-sans"
                />
              ) : (
                <div className="prose prose-slate max-w-none prose-headings:font-display prose-headings:font-bold prose-p:leading-relaxed prose-li:leading-relaxed text-slate-700">
                  <ReactMarkdown>{editedText}</ReactMarkdown>
                </div>
              )}
            </div>

            <div className="mt-12 pt-8 border-t border-slate-100 flex flex-wrap items-center gap-4">
              <span className="text-sm font-bold text-slate-400 uppercase tracking-widest w-full mb-2">Download As</span>
              <button 
                onClick={downloadPDF}
                className="flex-1 min-w-[120px] py-3 bg-red-50 text-red-600 rounded-xl font-bold hover:bg-red-100 transition-all flex items-center justify-center gap-2"
              >
                <FileDown size={18} /> PDF
              </button>
              <button 
                onClick={downloadDOCX}
                className="flex-1 min-w-[120px] py-3 bg-blue-50 text-blue-600 rounded-xl font-bold hover:bg-blue-100 transition-all flex items-center justify-center gap-2"
              >
                <FileDown size={18} /> DOCX
              </button>
              <button 
                onClick={downloadTXT}
                className="flex-1 min-w-[120px] py-3 bg-slate-50 text-slate-600 rounded-xl font-bold hover:bg-slate-100 transition-all flex items-center justify-center gap-2"
              >
                <FileDown size={18} /> TXT
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const HistoryModal = ({ summaries, onClose, onDelete }: { 
  summaries: Summary[], 
  onClose: () => void,
  onDelete: (id: string) => void
}) => {
  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-slate-900/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div 
        initial={{ scale: 0.9, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.9, y: 20 }}
        className="bg-white w-full max-w-2xl rounded-[2.5rem] shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-8 py-6 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <History className="text-primary" /> Your History
          </h2>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
            <X size={24} />
          </button>
        </div>
        <div className="p-4 max-h-[60vh] overflow-y-auto space-y-3">
          {summaries.length === 0 ? (
            <div className="py-20 text-center">
              <div className="w-16 h-16 bg-slate-50 rounded-2xl flex items-center justify-center mx-auto mb-4 text-slate-300">
                <History size={32} />
              </div>
              <p className="text-slate-500">No summaries found yet.</p>
            </div>
          ) : (
            summaries.map((s) => (
              <div key={s.id} className="group flex items-center justify-between p-4 bg-slate-50 hover:bg-white hover:shadow-md border border-transparent hover:border-slate-100 rounded-2xl transition-all">
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 rounded-xl bg-white shadow-sm flex items-center justify-center text-primary">
                    <FileText size={20} />
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 line-clamp-1">{s.fileName}</h4>
                    <p className="text-xs text-slate-500">
                      {s.createdAt?.toDate().toLocaleDateString()} • {s.summaryType} • {s.summaryLength}
                    </p>
                  </div>
                </div>
                <button 
                  onClick={() => onDelete(s.id)}
                  className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all opacity-0 group-hover:opacity-100"
                >
                  <Trash2 size={18} />
                </button>
              </div>
            ))
          )}
        </div>
        <div className="p-8 bg-slate-50 border-t border-slate-100">
          <button 
            onClick={onClose}
            className="w-full py-4 gradient-bg text-white rounded-2xl font-bold shadow-lg"
          >
            Close
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};

// --- Main App ---

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [view, setView] = useState<'landing' | 'upload' | 'result'>('landing');
  const [isProcessing, setIsProcessing] = useState(false);
  const [originalText, setOriginalText] = useState("");
  const [currentSummary, setCurrentSummary] = useState<Partial<Summary>>({});
  const [history, setHistory] = useState<Summary[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  
  const [summaryType, setSummaryType] = useState<'short' | 'detailed' | 'bullet'>('detailed');
  const [summaryLength, setSummaryLength] = useState<'short' | 'medium' | 'long'>('medium');

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  // History Listener
  useEffect(() => {
    if (!user) {
      setHistory([]);
      return;
    }

    const q = query(
      collection(db, 'summaries'),
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Summary));
      setHistory(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'summaries');
    });

    return () => unsubscribe();
  }, [user]);

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      setView('upload');
    } catch (err) {
      console.error(err);
    }
  };

  const handleSignOut = async () => {
    try {
      await logOut();
      setView('landing');
    } catch (err) {
      console.error(err);
    }
  };

  const generateSummary = async (text: string, fileName: string) => {
    if (!process.env.GEMINI_API_KEY) {
      alert("Gemini API Key is missing. Please configure it in the secrets panel.");
      return;
    }

    setIsProcessing(true);
    setOriginalText(text);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const model = ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `Summarize the following text. 
        Type: ${summaryType} (short summary, detailed summary, or bullet points).
        Length: ${summaryLength} (short, medium, or long).
        Format the output using Markdown for better readability.
        
        Text to summarize:
        ${text.substring(0, 30000)}`, // Limit text for token constraints
      });

      const response = await model;
      const summaryText = response.text || "Could not generate summary.";

      const summaryData = {
        userId: user?.uid || "anonymous",
        fileName,
        originalText: text.substring(0, 5000), // Store a snippet
        summaryText,
        summaryType,
        summaryLength,
        createdAt: serverTimestamp()
      };

      if (user) {
        await addDoc(collection(db, 'summaries'), summaryData);
      }

      setCurrentSummary({ ...summaryData, fileName });
      setView('result');
    } catch (err) {
      console.error(err);
      alert("Error generating summary. Please try again.");
    } finally {
      setIsProcessing(false);
    }
  };

  const deleteSummary = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'summaries', id));
    } catch (err) {
      console.error(err);
    }
  };

  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="animate-spin text-primary" size={40} />
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-white">
        <Navbar 
          user={user} 
          onSignIn={handleSignIn} 
          onSignOut={handleSignOut}
          onShowHistory={() => setShowHistory(true)}
        />

        <AnimatePresence mode="wait">
          {view === 'landing' && (
            <motion.div
              key="landing"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <Hero onGetStarted={() => user ? setView('upload') : handleSignIn()} />
              <Features />
              <section id="how-it-works" className="py-20 px-6">
                <div className="max-w-7xl mx-auto">
                  <div className="text-center mb-16">
                    <h2 className="text-4xl font-display font-bold mb-4">How it works</h2>
                    <p className="text-slate-600">Three simple steps to smarter learning.</p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-12">
                    {[
                      { step: "01", title: "Upload", desc: "Drag and drop your PDF, Word, or TXT file into our secure uploader." },
                      { step: "02", title: "Summarize", desc: "Our AI analyzes your document and generates a structured summary in seconds." },
                      { step: "03", title: "Download", desc: "Review, edit, and export your summary as a PDF, Word, or TXT file." }
                    ].map((s, i) => (
                      <div key={i} className="relative">
                        <div className="text-8xl font-display font-black text-slate-100 absolute -top-10 -left-4 -z-10">{s.step}</div>
                        <h3 className="text-2xl font-bold mb-4">{s.title}</h3>
                        <p className="text-slate-600 leading-relaxed">{s.desc}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            </motion.div>
          )}

          {view === 'upload' && (
            <motion.div
              key="upload"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="pt-32 pb-20 px-6"
            >
              <div className="max-w-4xl mx-auto">
                <div className="text-center mb-12">
                  <h2 className="text-4xl font-display font-bold mb-4">Create a new summary</h2>
                  <p className="text-slate-600">Select your preferences and upload your document.</p>
                </div>

                <div className="glass-card rounded-[2.5rem] p-8 md:p-12 mb-8">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-12">
                    <div>
                      <label className="block text-sm font-bold text-slate-400 uppercase tracking-widest mb-4">Summary Type</label>
                      <div className="grid grid-cols-3 gap-2">
                        {(['short', 'detailed', 'bullet'] as const).map((t) => (
                          <button
                            key={t}
                            onClick={() => setSummaryType(t)}
                            className={cn(
                              "py-3 rounded-xl font-bold text-sm capitalize transition-all",
                              summaryType === t ? "bg-primary text-white shadow-lg shadow-primary/20" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            )}
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-slate-400 uppercase tracking-widest mb-4">Summary Length</label>
                      <div className="grid grid-cols-3 gap-2">
                        {(['short', 'medium', 'long'] as const).map((l) => (
                          <button
                            key={l}
                            onClick={() => setSummaryLength(l)}
                            className={cn(
                              "py-3 rounded-xl font-bold text-sm capitalize transition-all",
                              summaryLength === l ? "bg-secondary text-white shadow-lg shadow-secondary/20" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            )}
                          >
                            {l}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <FileUploader 
                    onFileProcessed={generateSummary} 
                    isProcessing={isProcessing} 
                  />
                </div>
              </div>
            </motion.div>
          )}

          {view === 'result' && (
            <motion.div
              key="result"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pt-24"
            >
              <SummaryResult 
                summary={currentSummary} 
                originalText={originalText}
                onReset={() => setView('upload')}
                onUpdateSummary={(text) => setCurrentSummary(prev => ({ ...prev, summaryText: text }))}
              />
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showHistory && (
            <HistoryModal 
              summaries={history} 
              onClose={() => setShowHistory(false)} 
              onDelete={deleteSummary}
            />
          )}
        </AnimatePresence>

        <footer className="py-12 px-6 border-t border-slate-100 bg-slate-50">
          <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-8">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 gradient-bg rounded-lg flex items-center justify-center text-white">
                <FileText size={18} />
              </div>
              <span className="text-xl font-display font-bold tracking-tight">
                summarise<span className="gradient-text">.ai</span>
              </span>
            </div>
            <p className="text-slate-500 text-sm">© 2026 summarise.ai. Built for students worldwide.</p>
            <div className="flex items-center gap-6">
              <a href="#" className="text-slate-400 hover:text-primary transition-colors">Privacy</a>
              <a href="#" className="text-slate-400 hover:text-primary transition-colors">Terms</a>
              <a href="#" className="text-slate-400 hover:text-primary transition-colors">Support</a>
            </div>
          </div>
        </footer>
      </div>
    </ErrorBoundary>
  );
}
