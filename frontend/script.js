/* ==========================================================================
   AI STUDY ASSISTANT - FRONTEND LOGIC (VANILLA JS)
   Handles API communication for /generate-notes, /upload-pdf, /generate-quiz,
   and /define-keyword. Features two-column Word Explainer, sentence extraction,
   one-question-at-a-time interactive quiz stepper, and jsPDF export.
   ========================================================================== */

// API Base URL (Points to FastAPI local server)
const API_BASE_URL = "http://127.0.0.1:8000";

// Global application state
let currentRawNotes = "";
let currentKeywords = [];
let currentTitle = "Study";
let selectedPdfFile = null;
let currentSessionId = null;

// Quiz State
let currentQuizData = [];
let currentQuizIndex = 0;
let quizScoreCount = 0;

// ==========================================================================
// 1. DOM ELEMENT REFERENCES
// ==========================================================================
document.addEventListener("DOMContentLoaded", () => {
    // Forms & Inputs
    const notesForm = document.getElementById("notes-form");
    const topicInput = document.getElementById("topic-input");
    const styleSelect = document.getElementById("style-select");
    const generateBtn = document.getElementById("generate-btn");

    // Inline PDF Upload Elements
    const pdfFileInput = document.getElementById("pdf-file-input");
    const pdfFileBadge = document.getElementById("pdf-file-badge");
    const pdfFilenameText = document.getElementById("pdf-filename-text");
    const removePdfBtn = document.getElementById("remove-pdf-btn");

    // Loading & Error States
    const loadingState = document.getElementById("loading-state");
    const loadingText = document.getElementById("loading-text");
    const errorBanner = document.getElementById("error-banner");
    const errorTitle = document.getElementById("error-title");
    const errorMessage = document.getElementById("error-message");

    // Output Section
    const outputSection = document.getElementById("output-section");
    const topicBadge = document.getElementById("topic-badge");
    const notesContent = document.getElementById("notes-content");
    const keywordsList = document.getElementById("keywords-list");
    const keywordsCount = document.getElementById("keywords-count");
    const explainerContent = document.getElementById("explainer-content");

    // Action Buttons
    const quizBtn = document.getElementById("quiz-btn");
    const exportPdfBtn = document.getElementById("export-pdf-btn");
    const copyBtn = document.getElementById("copy-btn");
    const toast = document.getElementById("toast");

    // Quiz Section
    const quizSection = document.getElementById("quiz-section");
    const quizProgressText = document.getElementById("quiz-progress-text");
    const quizLoading = document.getElementById("quiz-loading");
    const quizContent = document.getElementById("quiz-content");

    // Word Explainer Search Elements
    const explainerSearchForm = document.getElementById("explainer-search-form");
    const explainerSearchInput = document.getElementById("explainer-search-input");

    // History Sidebar Elements
    const historyToggleBtn = document.getElementById("history-toggle-btn");
    const historyCountBadge = document.getElementById("history-count-badge");
    const historyOverlay = document.getElementById("history-overlay");
    const historyDrawer = document.getElementById("history-drawer");
    const closeHistoryBtn = document.getElementById("close-history-btn");
    const clearHistoryBtn = document.getElementById("clear-history-btn");
    const historyTotalCount = document.getElementById("history-total-count");
    const historyList = document.getElementById("history-list");

    // Configure Marked.js options
    if (window.marked) {
        marked.setOptions({
            breaks: true,
            gfm: true
        });
    }

    // ==========================================================================
    // 2. FEATURE 1: INLINE PDF FILE SELECTION & REMOVAL
    // ==========================================================================
    pdfFileInput.addEventListener("change", (e) => {
        if (e.target.files && e.target.files[0]) {
            const file = e.target.files[0];
            if (!file.name.toLowerCase().endsWith(".pdf")) {
                showToast("Please select a valid PDF (.pdf) file.");
                pdfFileInput.value = "";
                return;
            }
            selectedPdfFile = file;
            pdfFilenameText.textContent = file.name;
            pdfFileBadge.classList.remove("hidden");
            topicInput.placeholder = `Attached: ${file.name}`;
        }
    });

    removePdfBtn.addEventListener("click", () => {
        selectedPdfFile = null;
        pdfFileInput.value = "";
        pdfFileBadge.classList.add("hidden");
        topicInput.placeholder = "e.g. Parallel Processing, Quantum Computing, Photosynthesis...";
    });

    // ==========================================================================
    // 3. FORM SUBMISSION: TOPIC vs PDF ROUTING
    // ==========================================================================
    notesForm.addEventListener("submit", async (e) => {
        e.preventDefault();

        // 1. Check if PDF file is attached
        if (selectedPdfFile) {
            currentTitle = selectedPdfFile.name.replace(/\.pdf$/i, "");
            await handleUploadPdf(selectedPdfFile);
            return;
        }

        // 2. Else use Topic Input string
        const topic = topicInput.value.trim();
        const style = styleSelect.value;

        if (!topic) {
            showToast("Please enter a topic name or upload a PDF file.");
            return;
        }

        currentTitle = topic;
        await handleGenerateNotes(topic, style);
    });

    // ==========================================================================
    // 4. API CALLS: GENERATE NOTES & UPLOAD PDF
    // ==========================================================================

    /**
     * POST /generate-notes
     */
    async function handleGenerateNotes(topic, style) {
        showLoadingState("Synthesizing structured notes from topic...");

        try {
            const response = await fetch(`${API_BASE_URL}/generate-notes`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ topic, style })
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.detail || `Server error [${response.status}]`);
            }

            const data = await response.json();
            currentRawNotes = data.notes || "";
            currentKeywords = data.keywords || [];

            renderNotesUI(currentTitle, currentRawNotes, currentKeywords);
            saveNoteToHistory(currentTitle, currentRawNotes, currentKeywords, style);

        } catch (err) {
            console.error("Error generating notes:", err);
            showErrorState("Generation Failed", err.message || "Failed to connect to backend server.");
        }
    }

    /**
     * POST /upload-pdf
     */
    async function handleUploadPdf(file) {
        showLoadingState(`Extracting text from ${file.name}...`);

        try {
            const formData = new FormData();
            formData.append("file", file);

            const response = await fetch(`${API_BASE_URL}/upload-pdf`, {
                method: "POST",
                body: formData
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.detail || `PDF upload error [${response.status}]`);
            }

            const data = await response.json();
            currentRawNotes = data.notes || "";
            currentKeywords = data.keywords || [];

            renderNotesUI(currentTitle, currentRawNotes, currentKeywords);
            saveNoteToHistory(currentTitle, currentRawNotes, currentKeywords, "PDF Document");

        } catch (err) {
            console.error("Error processing PDF:", err);
            showErrorState("PDF Upload Failed", err.message || "Failed to parse PDF document.");
        }
    }

    // ==========================================================================
    // 5. FEATURES 2 & 3: TWO COLUMN LAYOUT & KEYWORD CLICK DEFINITION
    // ==========================================================================

    /**
     * Renders Markdown output, highlights keywords, populates keyword badges,
     * and resets Word Explainer right panel.
     */
    function renderNotesUI(title, markdownNotes, keywords) {
        hideLoadingState();
        hideErrorState();
        quizSection.classList.add("hidden");

        topicBadge.textContent = title;
        const htmlContent = window.marked ? marked.parse(markdownNotes) : markdownNotes;
        notesContent.innerHTML = htmlContent;

        // Reset Word Explainer Panel to placeholder
        resetWordExplainer();

        // DOM Keyword Highlighting & Badge Generation
        highlightKeywordsInDOM(notesContent, keywords);
        renderKeywordBadges(keywords);

        outputSection.classList.remove("hidden");
        outputSection.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function resetWordExplainer() {
        explainerContent.innerHTML = `
            <div class="explainer-placeholder">
                <i class="fa-solid fa-hand-pointer placeholder-icon"></i>
                <p>Click any highlighted keyword in the notes or a keyword badge below to view its explanation here.</p>
            </div>
        `;
    }

    /**
     * DOM-safe case-insensitive keyword replacement with click event bindings.
     */
    function highlightKeywordsInDOM(containerElement, keywords) {
        if (!keywords || keywords.length === 0) return;

        const sortedKeywords = [...keywords].sort((a, b) => b.length - a.length);

        sortedKeywords.forEach(keyword => {
            if (!keyword || !keyword.trim()) return;

            const escapedKeyword = keyword.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const regex = new RegExp(`\\b(${escapedKeyword})\\b`, 'gi');

            const walker = document.createTreeWalker(
                containerElement,
                NodeFilter.SHOW_TEXT,
                null,
                false
            );

            const textNodes = [];
            let currentNode;
            while ((currentNode = walker.nextNode())) {
                const parentName = currentNode.parentNode.nodeName.toUpperCase();
                if (parentName !== 'MARK' && parentName !== 'SCRIPT' && parentName !== 'STYLE') {
                    textNodes.push(currentNode);
                }
            }

            textNodes.forEach(node => {
                const text = node.nodeValue;
                if (regex.test(text)) {
                    const tempSpan = document.createElement('span');
                    tempSpan.innerHTML = text.replace(
                        regex,
                        `<mark class="keyword-highlight" data-keyword="${keyword.toLowerCase()}">$1</mark>`
                    );

                    const parent = node.parentNode;
                    while (tempSpan.firstChild) {
                        parent.insertBefore(tempSpan.firstChild, node);
                    }
                    parent.removeChild(node);
                }
            });
        });

        // Add Click event listeners to all generated <mark> tags
        const marks = containerElement.querySelectorAll("mark.keyword-highlight");
        marks.forEach(mark => {
            mark.addEventListener("click", () => {
                const kw = mark.textContent.trim();
                handleKeywordClick(kw);
            });
        });
    }

    function renderKeywordBadges(keywords) {
        keywordsList.innerHTML = "";
        keywordsCount.textContent = keywords.length;

        keywords.forEach(keyword => {
            const badge = document.createElement("span");
            badge.className = "keyword-badge";
            badge.innerHTML = `<i class="fa-solid fa-magnifying-glass"></i> ${keyword}`;

            badge.addEventListener("click", () => {
                focusKeywordInNotes(keyword);
                handleKeywordClick(keyword);
            });

            keywordsList.appendChild(badge);
        });
    }

    function focusKeywordInNotes(keyword) {
        const targetAttr = keyword.toLowerCase();
        const matches = notesContent.querySelectorAll(`mark[data-keyword="${targetAttr}"]`);

        if (matches.length > 0) {
            matches[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
            matches.forEach(mark => {
                mark.classList.remove('pulse-focus');
                void mark.offsetWidth;
                mark.classList.add('pulse-focus');
            });
        }
    }

    /**
     * Feature 3 Logic: POST /define-keyword & Right Column Word Explainer Update
     */
    /**
     * Feature 3 Logic: POST /define-keyword & Right Column Word Explainer Update
     */
    async function handleKeywordClick(keyword) {
        explainerContent.innerHTML = `
            <div class="explainer-loading">
                <div class="spinner-small"></div>
                <span>Analyzing term "${keyword}"...</span>
            </div>
        `;

        try {
            const response = await fetch(`${API_BASE_URL}/define-keyword`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ keyword, notes: currentRawNotes })
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.detail || "Failed to fetch keyword definition.");
            }

            const data = await response.json();

            // Attempt to find actual direct definition sentence/bullet point in notes
            const directSentence = extractSentenceFromNotes(keyword, currentRawNotes);

            if (data.found_in_notes && directSentence) {
                // Display direct definition sentence extracted from study notes
                explainerContent.innerHTML = `
                    <div class="explainer-card-body">
                        <h4 class="explainer-keyword-title">${keyword}</h4>
                        <div class="explainer-badge found">
                            <i class="fa-solid fa-file-lines"></i> Found in Notes
                        </div>
                        <blockquote class="explainer-quote">"${directSentence}"</blockquote>
                        <p class="explainer-note-hint">Direct definition sentence extracted from your study notes.</p>
                    </div>
                `;
            } else {
                // Show AI generated one-line definition if not explicitly defined in notes
                const definitionText = data.definition || `Clear definition for ${keyword}.`;
                explainerContent.innerHTML = `
                    <div class="explainer-card-body">
                        <h4 class="explainer-keyword-title">${keyword}</h4>
                        <div class="explainer-badge external">
                            <i class="fa-solid fa-robot"></i> AI Definition
                        </div>
                        <p class="explainer-text">${definitionText}</p>
                    </div>
                `;
            }

        } catch (err) {
            console.error("Error defining keyword:", err);
            explainerContent.innerHTML = `
                <div class="explainer-error">
                    <i class="fa-solid fa-circle-exclamation"></i>
                    <p>${err.message || "Could not fetch definition."}</p>
                </div>
            `;
        }
    }

    /**
     * Helper to extract ONLY a direct explanation sentence or bullet point.
     * Returns null if line is a heading, section title, or lacks explanatory text.
     */
    function extractSentenceFromNotes(keyword, notesText) {
        if (!notesText || !keyword) return null;

        const lowerKw = keyword.toLowerCase();
        const lines = notesText.split('\n');

        for (let line of lines) {
            let trimmed = line.trim();
            if (!trimmed) continue;

            // 1. REJECT Markdown Headings (#, ##, ###, ####)
            if (/^#+\s+/.test(trimmed)) {
                continue;
            }

            // 2. Check if line contains keyword
            if (trimmed.toLowerCase().includes(lowerKw)) {
                // Clean bullet dashes/asterisks/numbers/markdown
                let cleanLine = trimmed
                    .replace(/^[-*+]\s+/, '')
                    .replace(/^\d+[\.\)]\s+/, '')
                    .replace(/^#+\s+/, '')
                    .replace(/\*\*(.*?)\*\*/g, '$1')
                    .replace(/\*(.*?)\*/g, '$1')
                    .replace(/`(.*?)`/g, '$1')
                    .trim();

                // REJECT if line is too short / just a heading title (e.g. "Chlorophyll:" or "Chlorophyll")
                const words = cleanLine.split(/\s+/);
                if (words.length <= 3) {
                    continue;
                }

                // Split into sentences if line has multiple
                const sentences = cleanLine.split(/(?<=[.!?])\s+/);
                for (let sentence of sentences) {
                    const sTrim = sentence.trim();
                    const sWords = sTrim.split(/\s+/);

                    // Ensure sentence contains keyword and has substantial explanatory words (>= 5 words)
                    if (sTrim.toLowerCase().includes(lowerKw) && sWords.length >= 5) {
                        // Exclude table/figure/section label captions
                        if (!/^(Table|Figure|Section|Chapter|Page)\s+\d+/i.test(sTrim)) {
                            return sTrim;
                        }
                    }
                }

                if (words.length >= 5) {
                    return cleanLine;
                }
            }
        }

        // 3. Fallback: search sentences across non-heading text
        const nonHeadingText = notesText
            .split('\n')
            .filter(l => !l.trim().startsWith('#'))
            .join(' ');

        const cleanFullText = nonHeadingText.replace(/[*_`]/g, "");
        const allSentences = cleanFullText.split(/(?<=[.!?])\s+/);

        for (let s of allSentences) {
            const sTrim = s.trim();
            const sWords = sTrim.split(/\s+/);
            if (sTrim.toLowerCase().includes(lowerKw) && sWords.length >= 5) {
                return sTrim;
            }
        }

        // Return null if no direct explanation sentence exists in notes
        return null;
    }



    // ==========================================================================
    // 6. FEATURE 4: QUIZ (STEP-BY-STEP ONE QUESTION AT A TIME)
    // ==========================================================================
    quizBtn.addEventListener("click", async () => {
        if (!currentRawNotes) return;
        await handleGenerateQuiz(currentRawNotes);
    });

    async function handleGenerateQuiz(notes) {
        quizSection.classList.remove("hidden");
        quizLoading.classList.remove("hidden");
        quizContent.innerHTML = "";
        quizSection.scrollIntoView({ behavior: "smooth", block: "start" });

        try {
            const response = await fetch(`${API_BASE_URL}/generate-quiz`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ notes })
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.detail || "Failed to generate quiz.");
            }

            const data = await response.json();
            currentQuizData = data.quiz || [];
            currentQuizIndex = 0;
            quizScoreCount = 0;

            quizLoading.classList.add("hidden");
            renderQuizStep(currentQuizIndex);

        } catch (err) {
            console.error("Error generating quiz:", err);
            quizLoading.classList.add("hidden");
            quizContent.innerHTML = `<div class="error-inline"><i class="fa-solid fa-triangle-exclamation"></i> ${err.message}</div>`;
        }
    }

    /**
     * Renders a single question step for currentQuizIndex.
     */
    function renderQuizStep(index) {
        if (!currentQuizData || index >= currentQuizData.length) {
            renderQuizFinalScore();
            return;
        }

        const totalQuestions = currentQuizData.length;
        quizProgressText.textContent = `Question ${index + 1} of ${totalQuestions}`;

        const qItem = currentQuizData[index];
        const optionLetters = ["A", "B", "C", "D"];

        let optionsHtml = "";
        qItem.options.forEach((optText, optIdx) => {
            const letter = optionLetters[optIdx] || String.fromCharCode(65 + optIdx);
            optionsHtml += `
                <button type="button" class="quiz-option-btn" data-letter="${letter}">
                    <span class="opt-badge">${letter}</span>
                    <span class="opt-text">${optText}</span>
                </button>
            `;
        });

        quizContent.innerHTML = `
            <div class="quiz-step-card">
                <div class="quiz-step-num">Question ${index + 1} of ${totalQuestions}</div>
                <h3 class="quiz-step-question">${qItem.question}</h3>
                <div id="quiz-options-container" class="quiz-options-container">
                    ${optionsHtml}
                </div>
                <div id="quiz-feedback-box" class="quiz-feedback-box hidden"></div>
                <div id="quiz-next-container" class="quiz-next-container hidden">
                    <button type="button" id="next-q-btn" class="btn btn-primary">
                        <span>${index + 1 === totalQuestions ? "Finish Quiz & View Results" : "Next Question"}</span>
                        <i class="fa-solid fa-arrow-right"></i>
                    </button>
                </div>
            </div>
        `;

        // Bind Option Clicks
        const optionBtns = quizContent.querySelectorAll(".quiz-option-btn");
        const feedbackBox = document.getElementById("quiz-feedback-box");
        const nextContainer = document.getElementById("quiz-next-container");
        const nextQBtn = document.getElementById("next-q-btn");

        let answered = false;

        optionBtns.forEach(btn => {
            btn.addEventListener("click", () => {
                if (answered) return;
                answered = true;

                // Disable all option buttons
                optionBtns.forEach(b => b.classList.add("disabled"));

                const selectedLetter = btn.getAttribute("data-letter");
                const correctAnswerLetter = getCorrectLetter(qItem.answer, qItem.options);

                if (selectedLetter === correctAnswerLetter) {
                    quizScoreCount++;
                    btn.classList.add("correct");
                    feedbackBox.className = "quiz-feedback-box correct";
                    feedbackBox.innerHTML = `<i class="fa-solid fa-circle-check"></i> Correct! Excellent job.`;
                } else {
                    btn.classList.add("incorrect");
                    feedbackBox.className = "quiz-feedback-box incorrect";
                    feedbackBox.innerHTML = `<i class="fa-solid fa-circle-xmark"></i> Incorrect. Correct Answer: <strong>Option ${correctAnswerLetter}</strong>`;

                    // Highlight the correct option in green
                    optionBtns.forEach(b => {
                        if (b.getAttribute("data-letter") === correctAnswerLetter) {
                            b.classList.add("correct");
                        }
                    });
                }

                feedbackBox.classList.remove("hidden");
                nextContainer.classList.remove("hidden");
            });
        });

        nextQBtn.addEventListener("click", () => {
            currentQuizIndex++;
            renderQuizStep(currentQuizIndex);
        });
    }

    function getCorrectLetter(answerStr, optionsList) {
        if (!answerStr) return "A";
        const cleanAns = answerStr.trim().toUpperCase();
        if (["A", "B", "C", "D"].includes(cleanAns)) {
            return cleanAns;
        }
        // Match option index if answer matches option text
        const idx = optionsList.findIndex(opt => opt.trim().toUpperCase().includes(cleanAns));
        if (idx !== -1) {
            return ["A", "B", "C", "D"][idx];
        }
        return "A";
    }

    function renderQuizFinalScore() {
        const total = currentQuizData.length;
        const percentage = Math.round((quizScoreCount / total) * 100);
        quizProgressText.textContent = "Quiz Completed";

        quizContent.innerHTML = `
            <div class="quiz-final-card">
                <i class="fa-solid fa-trophy trophy-icon"></i>
                <h2>Quiz Completed!</h2>
                <div class="final-score-badge">${quizScoreCount} / ${total} (${percentage}%)</div>
                <p class="final-score-message">
                    ${percentage >= 80 ? "Outstanding performance! You have mastered these study notes." : "Good effort! Review the notes above to strengthen your knowledge."}
                </p>
                <button type="button" id="retake-quiz-btn" class="btn btn-accent">
                    <i class="fa-solid fa-rotate-right"></i>
                    <span>Retake Quiz</span>
                </button>
            </div>
        `;

        document.getElementById("retake-quiz-btn").addEventListener("click", async () => {
            if (!currentRawNotes) return;
            await handleGenerateQuiz(currentRawNotes);
        });

    }

    // ==========================================================================
    // 7. FEATURE 5: EXPORT AS PDF (jsPDF)
    // ==========================================================================
    exportPdfBtn.addEventListener("click", () => {
        if (!currentRawNotes) return;
        exportNotesToPdf(currentTitle, currentRawNotes);
    });

    function exportNotesToPdf(titleName, markdownText) {
        try {
            if (!window.jspdf || !window.jspdf.jsPDF) {
                showToast("jsPDF library loading error. Please refresh the page.");
                return;
            }

            const { jsPDF } = window.jspdf;
            const doc = new jsPDF({
                orientation: "portrait",
                unit: "mm",
                format: "a4"
            });

            // Strip Markdown symbols for clean PDF rendering
            const plainText = markdownText
                .replace(/^#+\s+/gm, "")
                .replace(/[*_`]/g, "")
                .replace(/\[(.*?)\]\(.*?\)/g, "$1");

            // Page styling & layout coordinates
            const margin = 15;
            const pageWidth = 210 - (margin * 2);
            let cursorY = 20;

            // Header Banner
            doc.setFont("helvetica", "bold");
            doc.setFontSize(18);
            doc.setTextColor(99, 102, 241); // Accent Purple
            doc.text(`${titleName} - Study Notes`, margin, cursorY);
            cursorY += 8;

            doc.setFontSize(9);
            doc.setTextColor(150, 150, 150);
            doc.text(`Generated by AI Study Assistant • ${new Date().toLocaleDateString()}`, margin, cursorY);
            cursorY += 6;

            // Divider Line
            doc.setDrawColor(220, 220, 220);
            doc.line(margin, cursorY, 210 - margin, cursorY);
            cursorY += 10;

            // Content Body Text
            doc.setFont("helvetica", "normal");
            doc.setFontSize(10);
            doc.setTextColor(30, 30, 30);

            const splitLines = doc.splitTextToSize(plainText, pageWidth);

            splitLines.forEach(line => {
                if (cursorY > 275) {
                    doc.addPage();
                    cursorY = 20;
                }
                doc.text(line, margin, cursorY);
                cursorY += 5;
            });

            // Compute sanitized filename
            const sanitizedTitle = titleName
                .replace(/[^a-zA-Z0-9\s-_]/g, "")
                .trim()
                .replace(/\s+/g, "-");

            const filename = `${sanitizedTitle || "Study"}-notes.pdf`;
            doc.save(filename);

            showToast(`Exported ${filename}`);

        } catch (err) {
            console.error("Error exporting PDF:", err);
            showToast("Failed to generate PDF export.");
        }
    }

    // ==========================================================================
    // 8. HELPER UTILITIES & UI STATES
    // ==========================================================================

    function showLoadingState(message = "Synthesizing notes & extracting key concepts...") {
        loadingText.textContent = message;
        loadingState.classList.remove("hidden");
        errorBanner.classList.add("hidden");
        outputSection.classList.add("hidden");
        quizSection.classList.add("hidden");
        generateBtn.disabled = true;
    }

    function hideLoadingState() {
        loadingState.classList.add("hidden");
        generateBtn.disabled = false;
    }

    function showErrorState(title, message) {
        hideLoadingState();
        outputSection.classList.add("hidden");
        quizSection.classList.add("hidden");
        errorTitle.textContent = title;
        errorMessage.textContent = message;
        errorBanner.classList.remove("hidden");
        errorBanner.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function hideErrorState() {
        errorBanner.classList.add("hidden");
    }

    copyBtn.addEventListener("click", () => {
        if (!currentRawNotes) return;
        copyToClipboard(currentRawNotes);
    });

    async function copyToClipboard(text) {
        try {
            await navigator.clipboard.writeText(text);
            showToast("Notes copied to clipboard!");
        } catch (err) {
            const textArea = document.createElement("textarea");
            textArea.value = text;
            document.body.appendChild(textArea);
            textArea.select();
            document.execCommand("copy");
            document.body.removeChild(textArea);
            showToast("Notes copied to clipboard!");
        }
    }

    function showToast(message) {
        const toastMsg = document.getElementById("toast-message");
        if (toastMsg) toastMsg.textContent = message;

        toast.classList.remove("hidden");
        setTimeout(() => {
            toast.classList.add("hidden");
        }, 2500);
    }

    // ==========================================================================
    // 9. FEATURE: WORD EXPLAINER SEARCH INPUT
    // ==========================================================================
    if (explainerSearchForm) {
        explainerSearchForm.addEventListener("submit", (e) => {
            e.preventDefault();
            const term = explainerSearchInput ? explainerSearchInput.value.trim() : "";
            if (!term) {
                showToast("Please enter a word to search.");
                return;
            }
            if (!currentRawNotes) {
                showToast("Please generate or load notes first to search definitions.");
                return;
            }
            focusKeywordInNotes(term);
            handleKeywordClick(term);
        });
    }

    // ==========================================================================
    // 10. FEATURE: NOTES HISTORY & LOCALSTORAGE MANAGEMENT
    // ==========================================================================
    const HISTORY_STORAGE_KEY = "ai_study_assistant_history";

    function getHistoryFromStorage() {
        try {
            const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
            return raw ? JSON.parse(raw) : [];
        } catch (e) {
            console.error("Failed to parse history from localStorage:", e);
            return [];
        }
    }

    function saveHistoryToStorage(historyArray) {
        try {
            localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(historyArray));
        } catch (e) {
            console.error("Failed to save history to localStorage:", e);
        }
    }

    function saveNoteToHistory(topic, notes, keywords, style) {
        if (!notes) return;
        const now = new Date();
        const session = {
            id: Date.now().toString(),
            topic: topic || "Study Notes",
            style: style || "bullet",
            notes: notes,
            keywords: keywords || [],
            timestamp: now.toISOString(),
            formattedDate: now.toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            })
        };

        currentSessionId = session.id;
        let history = getHistoryFromStorage();

        // Remove duplicate if same topic and notes content already saved
        history = history.filter(item => !(item.topic === session.topic && item.notes === session.notes));
        history.unshift(session);

        // Limit to 50 items
        if (history.length > 50) {
            history = history.slice(0, 50);
        }

        saveHistoryToStorage(history);
        updateHistoryUI();
    }

    function deleteHistoryItem(id, e) {
        if (e) e.stopPropagation();
        let history = getHistoryFromStorage();
        history = history.filter(item => item.id !== id);
        saveHistoryToStorage(history);
        if (currentSessionId === id) {
            currentSessionId = null;
        }
        updateHistoryUI();
        showToast("History session removed.");
    }

    function clearHistory() {
        try {
            localStorage.removeItem(HISTORY_STORAGE_KEY);
        } catch (e) {
            console.error("Failed to clear history:", e);
        }
        currentSessionId = null;
        updateHistoryUI();
        showToast("All saved history cleared.");
    }

    function updateHistoryUI() {
        const history = getHistoryFromStorage();
        const count = history.length;

        // Update Header Badge
        if (historyCountBadge) {
            if (count > 0) {
                historyCountBadge.textContent = count;
                historyCountBadge.classList.remove("hidden");
            } else {
                historyCountBadge.classList.add("hidden");
            }
        }

        // Update Drawer Subtitle Count
        if (historyTotalCount) {
            historyTotalCount.textContent = `${count} session${count === 1 ? '' : 's'} saved`;
        }

        // Update History List HTML
        if (!historyList) return;

        if (count === 0) {
            historyList.innerHTML = `
                <div class="history-empty-state">
                    <i class="fa-solid fa-folder-open history-empty-icon"></i>
                    <p>No saved note sessions yet.</p>
                    <span class="loading-subtext">Generated notes will automatically be saved here.</span>
                </div>
            `;
            return;
        }

        historyList.innerHTML = "";
        history.forEach(item => {
            const card = document.createElement("div");
            card.className = `history-item-card ${item.id === currentSessionId ? 'active' : ''}`;

            const keywordsBadgesHtml = (item.keywords || [])
                .slice(0, 3)
                .map(kw => `<span class="history-kw-tag">${escapeHtml(kw)}</span>`)
                .join("");

            card.innerHTML = `
                <div class="history-item-top">
                    <h4 class="history-item-title">${escapeHtml(item.topic)}</h4>
                    <button type="button" class="history-delete-item-btn" title="Delete session">&times;</button>
                </div>
                <div class="history-item-meta">
                    <span class="history-style-tag">${escapeHtml(item.style || "bullet")}</span>
                    <span>&bull;</span>
                    <span>${escapeHtml(item.formattedDate || "")}</span>
                </div>
                ${keywordsBadgesHtml ? `<div class="history-keywords-preview">${keywordsBadgesHtml}</div>` : ''}
            `;

            // Click card to load history item back into main view
            card.addEventListener("click", () => {
                currentSessionId = item.id;
                currentTitle = item.topic;
                currentRawNotes = item.notes;
                currentKeywords = item.keywords || [];

                renderNotesUI(currentTitle, currentRawNotes, currentKeywords);
                closeHistoryDrawer();
                showToast(`Loaded "${item.topic}" from history`);
                updateHistoryUI();
            });

            // Delete button listener
            const deleteBtn = card.querySelector(".history-delete-item-btn");
            if (deleteBtn) {
                deleteBtn.addEventListener("click", (e) => {
                    deleteHistoryItem(item.id, e);
                });
            }

            historyList.appendChild(card);
        });
    }

    function escapeHtml(str) {
        if (!str) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function openHistoryDrawer() {
        if (historyOverlay) historyOverlay.classList.remove("hidden");
        if (historyDrawer) historyDrawer.classList.remove("hidden");
        updateHistoryUI();
    }

    function closeHistoryDrawer() {
        if (historyOverlay) historyOverlay.classList.add("hidden");
        if (historyDrawer) historyDrawer.classList.add("hidden");
    }

    // Bind Drawer Open/Close Listeners
    if (historyToggleBtn) historyToggleBtn.addEventListener("click", openHistoryDrawer);
    if (closeHistoryBtn) closeHistoryBtn.addEventListener("click", closeHistoryDrawer);
    if (historyOverlay) historyOverlay.addEventListener("click", closeHistoryDrawer);
    if (clearHistoryBtn) {
        clearHistoryBtn.addEventListener("click", () => {
            const history = getHistoryFromStorage();
            if (history.length === 0) {
                showToast("History is already empty.");
                return;
            }
            if (confirm("Are you sure you want to clear all saved note sessions?")) {
                clearHistory();
            }
        });
    }

    // Keyboard ESC listener to close drawer
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && historyDrawer && !historyDrawer.classList.contains("hidden")) {
            closeHistoryDrawer();
        }
    });

    // Initialize history state on app startup
    updateHistoryUI();
});
