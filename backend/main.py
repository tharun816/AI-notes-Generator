import os
import json
import re
import io
import requests
from typing import Optional, List
from fastapi import FastAPI, HTTPException, status, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from dotenv import load_dotenv
from pypdf import PdfReader

# ==========================================
# 1. ENVIRONMENT CONFIGURATION & SETUP
# ==========================================
load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

app = FastAPI(
    title="AI Study Assistant API",
    description="Backend service for generating structured notes, PDF notes extraction, practice quizzes, and keyword definitions using OpenRouter API.",
    version="2.0.0"
)

# ==========================================
# 2. CORS MIDDLEWARE CONFIGURATION
# ==========================================
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ==========================================
# 3. REQUEST & RESPONSE SCHEMAS
# ==========================================
class NotesRequest(BaseModel):
    """
    Pydantic model validating incoming HTTP request payload.
    - topic: The subject/topic for note generation.
    - style: Note style format ('bullet', 'cornell', or 'summary').
    """
    topic: str = Field(..., min_length=2, description="Topic to generate notes for")
    style: str = Field(..., description="Style format: 'bullet', 'cornell', or 'summary'")


class NotesResponse(BaseModel):
    """
    Pydantic model defining standard API response output.
    - notes: Well-structured markdown text.
    - keywords: List of 8 to 12 key terms extracted from the notes.
    """
    notes: str
    keywords: List[str]


class QuizRequest(BaseModel):
    """
    Payload containing already generated notes to synthesize a 5-question MCQ quiz.
    """
    notes: str = Field(..., min_length=10, description="Notes content to generate quiz from")


class QuizQuestion(BaseModel):
    """
    Single Multiple-Choice Question structure.
    """
    question: str
    options: List[str]
    answer: str


class QuizResponse(BaseModel):
    """
    Response model for quiz generator endpoint.
    """
    quiz: List[QuizQuestion]


class DefineKeywordRequest(BaseModel):
    """
    Payload for keyword definition lookup.
    """
    keyword: str = Field(..., min_length=1, description="Keyword to define")
    notes: str = Field(..., min_length=10, description="Contextual notes text")


class DefineKeywordResponse(BaseModel):
    """
    Response model for keyword definition lookup.
    """
    definition: Optional[str] = None
    found_in_notes: bool


# ==========================================
# 4. HELPER FUNCTIONS
# ==========================================
api_key = os.getenv("OPENROUTER_API_KEY")
OPENROUTER_MODEL = "meta-llama/llama-3.3-70b-instruct"


def get_style_prompt(style: str) -> str:
    """
    Returns specific formatting instructions based on selected note style.
    """
    style_lower = style.lower()
    if style_lower == "cornell":
        return (
            "Format the notes strictly using the Cornell Note-Taking System with three clear sections:\n"
            "1. ### Cue Column / Key Questions & Concepts\n"
            "2. ### Main Notes (Detailed outline with bullet points)\n"
            "3. ### Summary (Concise bottom summary)"
        )
    elif style_lower == "summary":
        return (
            "Format the notes as a comprehensive Executive Summary:\n"
            "- Begin with an Overview paragraph\n"
            "- Follow with Key Takeaways (bullet points)\n"
            "- Conclude with Detailed Insights section"
        )
    else:  # Default to bullet style
        return (
            "Format the notes using a Bullet Points structure:\n"
            "- Use bold subheadings for main subtopics\n"
            "- Use concise bullet points and nested sub-bullets for details\n"
            "- End with a short 'Key Highlights' summary"
        )


def clean_json_string(raw_text: str) -> str:
    """
    Helper function to strip markdown backticks or extra whitespace if model wraps JSON.
    """
    text = raw_text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\n?", "", text)
        text = re.sub(r"\n?```$", "", text)
    return text.strip()


def query_openrouter_llm(prompt: str, system_message: str = "You are an expert AI study assistant that outputs strictly formatted JSON.") -> dict:
    """
    Reusable helper to send completion requests to OpenRouter API.
    """
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="OPENROUTER_API_KEY is not configured in environment."
        )

    url = "https://openrouter.ai/api/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key.strip()}",
        "Content-Type": "application/json"
    }

    request_body = {
        "model": OPENROUTER_MODEL,
        "messages": [
            {
                "role": "system",
                "content": system_message
            },
            {
                "role": "user",
                "content": prompt
            }
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0.7
    }

    try:
        response = requests.post(url, headers=headers, json=request_body, timeout=45)
        if response.status_code != 200:
            error_data = response.json() if response.text else {}
            error_msg = error_data.get("error", {}).get("message", response.text)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED if response.status_code == 401 else status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"OpenRouter API Error [{response.status_code}]: {error_msg}"
            )

        res_data = response.json()
        choices = res_data.get("choices", [])
        if not choices:
            raise ValueError("No choices returned from OpenRouter API response.")

        raw_response_text = choices[0].get("message", {}).get("content", "")
        if not raw_response_text:
            raise ValueError("Empty message content received from OpenRouter API.")

        cleaned_json = clean_json_string(raw_response_text)
        return json.loads(cleaned_json)
    except json.JSONDecodeError as err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to parse JSON response from AI model: {str(err)}"
        )
    except requests.exceptions.RequestException as err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"HTTP Request to OpenRouter API failed: {str(err)}"
        )


# ==========================================
# 5. API ENDPOINTS
# ==========================================
@app.get("/")
def read_root():
    """Health check endpoint to verify backend status."""
    return {"status": "online", "message": "AI Study Assistant Backend is running."}


@app.post("/generate-notes", response_model=NotesResponse)
async def generate_notes(payload: NotesRequest):
    """
    POST Endpoint: /generate-notes
    Accepts topic and style, queries OpenRouter API,
    and returns structured markdown notes and 8-12 keywords as JSON.
    """
    style_instruction = get_style_prompt(payload.style)

    prompt = f"""Generate study notes on the topic: "{payload.topic}".

{style_instruction}

IMPORTANT REQUIREMENTS:
1. Return ONLY a valid JSON object matching this exact schema:
{{
  "notes": "Full markdown formatted string of the generated notes",
  "keywords": ["keyword1", "keyword2", ...]
}}
2. "notes" must contain well-structured, informative Markdown notes with headings, bold text, and lists.
3. "keywords" must be an array of EXACTLY 8 to 12 important terms, concepts, or technical words featured in the notes.
4. Do NOT wrap the JSON in extra text outside the JSON object. Do not include markdown codeblocks around the JSON.
"""

    try:
        parsed_data = query_openrouter_llm(prompt)
        notes_content = parsed_data.get("notes")
        keywords_list = parsed_data.get("keywords")

        if not notes_content or not isinstance(keywords_list, list):
            raise ValueError("Response JSON missing 'notes' string or 'keywords' array.")

        return NotesResponse(
            notes=notes_content,
            keywords=keywords_list
        )
    except Exception as err:
        if isinstance(err, HTTPException):
            raise err
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error generating notes: {str(err)}"
        )


@app.post("/upload-pdf", response_model=NotesResponse)
async def upload_pdf(file: UploadFile = File(...)):
    """
    POST Endpoint: /upload-pdf
    Accepts a PDF file upload, extracts text using pypdf,
    queries OpenRouter API to generate structured study notes and 8-12 keywords.
    """
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid file format. Only PDF files (.pdf) are supported."
        )

    try:
        pdf_bytes = await file.read()
        try:
            pdf_reader = PdfReader(io.BytesIO(pdf_bytes))
            extracted_text = ""
            for page in pdf_reader.pages:
                page_text = page.extract_text()
                if page_text:
                    extracted_text += page_text + "\n"
        except Exception as pdf_err:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Could not parse uploaded PDF file: {str(pdf_err)}"
            )

        if not extracted_text.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Could not extract readable text from the uploaded PDF file."
            )


        # Limit text length if extremely long to stay within token limits
        truncated_text = extracted_text[:12000]

        prompt = f"""Read the following document text extracted from a PDF and generate comprehensive, high-quality study notes.

DOCUMENT TEXT:
{truncated_text}

IMPORTANT REQUIREMENTS:
1. Return ONLY a valid JSON object matching this exact schema:
{{
  "notes": "Full markdown formatted string of the generated notes",
  "keywords": ["keyword1", "keyword2", ...]
}}
2. "notes" must contain well-structured, informative Markdown notes with clear headings, subheadings, key bullet points, and summaries based on the document.
3. "keywords" must be an array of EXACTLY 8 to 12 important terms, concepts, or technical words featured in the notes.
4. Do NOT wrap the JSON in extra text outside the JSON object. Do not include markdown codeblocks around the JSON.
"""

        parsed_data = query_openrouter_llm(prompt)
        notes_content = parsed_data.get("notes")
        keywords_list = parsed_data.get("keywords")

        if not notes_content or not isinstance(keywords_list, list):
            raise ValueError("Response JSON missing 'notes' string or 'keywords' array.")

        return NotesResponse(
            notes=notes_content,
            keywords=keywords_list
        )

    except HTTPException as err:
        raise err
    except Exception as err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error processing PDF upload: {str(err)}"
        )


@app.post("/generate-quiz", response_model=QuizResponse)
async def generate_quiz(payload: QuizRequest):
    """
    POST Endpoint: /generate-quiz
    Accepts notes content and asks LLM to generate 5 MCQ questions with 4 options each and the correct answer.
    """
    prompt = f"""Based on the following study notes, generate 5 multiple-choice questions (MCQs) for a practice quiz.

NOTES CONTENT:
{payload.notes}

IMPORTANT REQUIREMENTS:
1. Return ONLY a valid JSON object matching this exact schema:
{{
  "quiz": [
    {{
      "question": "Question text here",
      "options": ["A", "B", "C", "D"],
      "answer": "A"
    }}
  ]
}}
2. "quiz" must be an array of EXACTLY 5 question objects.
3. Each question object must have:
   - "question": a clear, relevant question testing understanding of the notes.
   - "options": an array of EXACTLY 4 distinct option strings (Option A, Option B, Option C, Option D).
   - "answer": the correct option string or option indicator ("A", "B", "C", or "D").
4. Do NOT include any text or explanation outside the JSON structure.
"""

    try:
        parsed_data = query_openrouter_llm(prompt)
        quiz_list = parsed_data.get("quiz")

        if not isinstance(quiz_list, list) or len(quiz_list) == 0:
            raise ValueError("Response JSON missing 'quiz' array.")

        validated_quiz = []
        for q in quiz_list:
            question_text = q.get("question")
            options_list = q.get("options")
            answer_val = q.get("answer")
            if not question_text or not isinstance(options_list, list) or not answer_val:
                continue
            validated_quiz.append(QuizQuestion(
                question=question_text,
                options=options_list,
                answer=str(answer_val)
            ))

        return QuizResponse(quiz=validated_quiz)

    except HTTPException as err:
        raise err
    except Exception as err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error generating quiz: {str(err)}"
        )


@app.post("/define-keyword", response_model=DefineKeywordResponse)
async def define_keyword(payload: DefineKeywordRequest):
    """
    POST Endpoint: /define-keyword
    Checks if notes contain a clear explanation of keyword.
    Returns found_in_notes boolean and a concise one-line definition.
    """
    prompt = f"""Analyze if the following study notes already contain a clear, explicit explanation or definition of the keyword: "{payload.keyword}".

STUDY NOTES:
{payload.notes}

INSTRUCTIONS:
1. Determine if the study notes contain an actual sentence or bullet point defining or explaining what "{payload.keyword}" means (ignoring mere headings or title mentions).
2. Set "found_in_notes" to true ONLY IF the notes contain a full sentence or bullet point explaining "{payload.keyword}". Otherwise set "found_in_notes" to false.
3. Provide a clear, simple, accurate one-line definition of "{payload.keyword}" in the "definition" field.

Return ONLY a valid JSON object matching this exact schema:
{{
  "found_in_notes": true or false,
  "definition": "A clear, simple, one-line definition of {payload.keyword}."
}}
"""

    try:
        parsed_data = query_openrouter_llm(prompt)
        found_in_notes = parsed_data.get("found_in_notes", False)
        definition_text = parsed_data.get("definition")

        return DefineKeywordResponse(
            definition=str(definition_text) if definition_text else f"Definition for {payload.keyword}.",
            found_in_notes=bool(found_in_notes)
        )

    except HTTPException as err:
        raise err
    except Exception as err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error defining keyword: {str(err)}"
        )

