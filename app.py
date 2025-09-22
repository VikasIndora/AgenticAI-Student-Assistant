import os
import pickle
from flask import Flask, render_template, request, jsonify, redirect, session, url_for
from werkzeug.utils import secure_filename
import google.oauth2.credentials
from google_auth_oauthlib.flow import Flow
from google.auth.transport.requests import Request
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError
import base64
from email.mime.text import MIMEText

# LangChain and Gemini specific imports
from langchain_google_genai import GoogleGenerativeAI, GoogleGenerativeAIEmbeddings
from langchain.vectorstores.faiss import FAISS
from langchain.text_splitter import RecursiveCharacterTextSplitter
from langchain.chains import RetrievalQA
from langchain.prompts import PromptTemplate
from PyPDF2 import PdfReader

# --- CONFIGURATION ---
app = Flask(__name__)
app.secret_key = 'your_super_secret_key' # Replace with a real secret key
app.config['UPLOAD_FOLDER'] = 'uploads'
os.environ["OAUTHLIB_INSECURE_TRANSPORT"] = "1" # For local development only

# !!! IMPORTANT: PASTE YOUR GEMINI API KEY HERE !!!
GEMINI_API_KEY = "AIzaSyDsyU-9txS2AA9DuQVxjyFDsVvMIsKzpco"

# Ensure the upload folder exists
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

# Google OAuth 2.0 setup
CLIENT_SECRETS_FILE = "credentials.json"
SCOPES = ['https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/calendar.events']

# --- GOOGLE AUTH & API HELPERS ---

def get_credentials():
    creds = None
    if 'credentials' in session:
        creds_data = pickle.loads(base64.b64decode(session['credentials']))
        creds = google.oauth2.credentials.Credentials(**creds_data)
    
    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
            session['credentials'] = base64.b64encode(pickle.dumps(creds_to_dict(creds))).decode('utf-8')
        else:
            return None # Not logged in
    return creds

def creds_to_dict(creds):
    return {'token': creds.token,
            'refresh_token': creds.refresh_token,
            'token_uri': creds.token_uri,
            'client_id': creds.client_id,
            'client_secret': creds.client_secret,
            'scopes': creds.scopes}

# --- LANGCHAIN & AI HELPERS ---

def get_pdf_text(pdf_path):
    text = ""
    with open(pdf_path, 'rb') as pdf_file:
        pdf_reader = PdfReader(pdf_file)
        for page in pdf_reader.pages:
            text += page.extract_text()
    return text

def create_vector_store(text):
    text_splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=100)
    chunks = text_splitter.split_text(text)
    embeddings = GoogleGenerativeAIEmbeddings(model="models/embedding-001", google_api_key=GEMINI_API_KEY)
    vector_store = FAISS.from_texts(chunks, embedding=embeddings)
    return vector_store

def create_qa_chain():
    prompt_template = """
    You are an AI assistant for a college student. Answer the question based ONLY on the provided context.
    If the answer is not in the context, say "I cannot find that information in the provided document."
    Do not make up information.
    
    Context:
    {context}
    
    Question:
    {question}
    
    Answer:
    """
    prompt = PromptTemplate(template=prompt_template, input_variables=["context", "question"])
    llm = GoogleGenerativeAI(model="gemini-pro", google_api_key=GEMINI_API_KEY, temperature=0.3)
    chain = RetrievalQA.from_chain_type(
        llm=llm,
        chain_type="stuff",
        retriever=app.vector_store.as_retriever(),
        chain_type_kwargs={"prompt": prompt},
        return_source_documents=False
    )
    return chain

# --- FLASK ROUTES ---

@app.route('/')
def index():
    creds = get_credentials()
    is_logged_in = True if creds else False
    return render_template('index.html', is_logged_in=is_logged_in)

@app.route('/login')
def login():
    flow = Flow.from_client_secrets_file(CLIENT_SECRETS_FILE, scopes=SCOPES)
    flow.redirect_uri = url_for('oauth2callback', _external=True)
    authorization_url, state = flow.authorization_url(access_type='offline', include_granted_scopes='true')
    session['state'] = state
    return redirect(authorization_url)

@app.route('/oauth2callback')
def oauth2callback():
    state = session['state']
    flow = Flow.from_client_secrets_file(CLIENT_SECRETS_FILE, scopes=SCOPES, state=state)
    flow.redirect_uri = url_for('oauth2callback', _external=True)
    authorization_response = request.url
    flow.fetch_token(authorization_response=authorization_response)
    credentials = flow.credentials
    session['credentials'] = base64.b64encode(pickle.dumps(creds_to_dict(credentials))).decode('utf-8')
    return redirect(url_for('index'))

@app.route('/logout')
def logout():
    session.pop('credentials', None)
    return redirect(url_for('index'))

@app.route('/upload_policy', methods=['POST'])
def upload_policy():
    if 'policyFile' not in request.files:
        return jsonify({'error': 'No file part'}), 400
    file = request.files['policyFile']
    if file.filename == '':
        return jsonify({'error': 'No selected file'}), 400
    if file and file.filename.endswith('.pdf'):
        try:
            filename = secure_filename(file.filename)
            filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
            file.save(filepath)

            # Process PDF and create vector store
            raw_text = get_pdf_text(filepath)
            app.vector_store = create_vector_store(raw_text)
            session['policy_text'] = raw_text # Store text for task extraction
            
            return jsonify({'success': True, 'filename': filename}), 200
        except Exception as e:
            return jsonify({'error': f'Error processing PDF: {str(e)}'}), 500
    return jsonify({'error': 'Invalid file type, please upload a PDF'}), 400

@app.route('/ask_policy', methods=['POST'])
def ask_policy():
    if not hasattr(app, 'vector_store'):
        return jsonify({'answer': 'Please upload a policy document first.'})
    
    query = request.json.get('query')
    if not query:
        return jsonify({'error': 'No query provided'}), 400
        
    try:
        qa_chain = create_qa_chain()
        result = qa_chain({"query": query})
        return jsonify({'answer': result['result']})
    except Exception as e:
        return jsonify({'error': f'Error querying AI: {str(e)}'}), 500

@app.route('/extract_tasks', methods=['GET'])
def extract_tasks():
    if 'policy_text' not in session:
        return jsonify({'tasks': []})

    text = session.get('policy_text', '').lower()
    # Simple heuristic-based extraction
    import re
    tasks = []
    # Regex to find keywords followed by dates (very basic)
    # This can be significantly improved with more advanced NLP
    pattern = r'(assignment|exam|project|quiz|due)[\s\w,]*?(on|by|date)[\s:]*([\w\s,]+\d{1,2}(st|nd|rd|th)?(,\s*\d{4})?)'
    
    for match in re.finditer(pattern, text):
        tasks.append({
            'name': match.group(1).capitalize(),
            'dueDate': match.group(3).strip()
        })
    
    # Remove duplicates
    unique_tasks = [dict(t) for t in {tuple(d.items()) for d in tasks}]
    
    return jsonify({'tasks': unique_tasks})


@app.route('/send_email', methods=['POST'])
def send_email():
    creds = get_credentials()
    if not creds:
        return jsonify({'error': 'User not authenticated'}), 401
    
    data = request.json
    to_email = data.get('to')
    subject = data.get('subject')
    body = data.get('body')

    if not all([to_email, subject, body]):
        return jsonify({'error': 'Missing required fields'}), 400

    try:
        service = build('gmail', 'v1', credentials=creds)
        message = MIMEText(body)
        message['to'] = to_email
        message['subject'] = subject
        create_message = {'raw': base64.urlsafe_b64encode(message.as_bytes()).decode()}
        
        send_message = (service.users().messages().send(userId="me", body=create_message).execute())
        return jsonify({'success': True, 'messageId': send_message['id']})
    except HttpError as error:
        return jsonify({'error': f'An error occurred: {error}'}), 500

@app.route('/sync_calendar', methods=['POST'])
def sync_calendar():
    creds = get_credentials()
    if not creds:
        return jsonify({'error': 'User not authenticated'}), 401
    
    tasks = request.json.get('tasks')
    if not tasks:
        return jsonify({'error': 'No tasks provided'}), 400

    try:
        service = build('calendar', 'v3', credentials=creds)
        events_created = 0
        for task in tasks:
            # Basic date parsing - needs improvement for real-world use
            import datetime
            try:
                # Assuming date format like "2025-09-27"
                event_date = datetime.datetime.strptime(task['dueDate'], '%Y-%m-%d').date()
            except ValueError:
                continue # Skip tasks with unparsable dates
            
            event = {
                'summary': task['name'],
                'description': f"Priority: {task['priority']}",
                'start': {
                    'date': event_date.isoformat(),
                    'timeZone': 'Asia/Kolkata',
                },
                'end': {
                    'date': event_date.isoformat(),
                    'timeZone': 'Asia/Kolkata',
                },
                'reminders': {
                    'useDefault': False,
                    'overrides': [
                        {'method': 'popup', 'minutes': 24 * 60}, # 1 day before
                        {'method': 'popup', 'minutes': 60},      # 1 hour before
                    ],
                },
            }
            service.events().insert(calendarId='primary', body=event).execute()
            events_created += 1
            
        return jsonify({'success': True, 'events_created': events_created})
    except HttpError as error:
        return jsonify({'error': f'An error occurred: {error}'}), 500

import logging
logging.basicConfig(level=logging.DEBUG)

@app.errorhandler(500)
def internal_error(error):
    return f"Internal error: {error}", 500

@app.errorhandler(404)
def not_found(error):
    return f"Not found: {error}", 404

@app.route('/test')
def test():
    return "Flask is working!"

@app.route('/debug-static')
def debug_static():
    import os
    static_path = os.path.join(app.root_path, 'static')
    files = []
    for root, dirs, filenames in os.walk(static_path):
        for filename in filenames:
            files.append(os.path.join(root, filename))
    return f"Static path: {static_path}<br>Files found: <br>" + "<br>".join(files)

@app.route('/test-static')
def test_static():
    return """
    <html>
    <head>
        <link rel="stylesheet" href="/static/css/style.css">
    </head>
    <body>
        <h1>Static File Test</h1>
        <script src="/static/js/script.js"></script>
        <script>console.log('JavaScript loaded successfully!');</script>
    </body>
    </html>
    """

@app.route('/test-simple')
def test_simple():
    return '''
    <!DOCTYPE html>
    <html>
    <head><title>Simple Test</title></head>
    <body>
        <h1>Simple Test - No JavaScript</h1>
        <p>If you can see this, Flask is working fine.</p>
    </body>
    </html>
    '''

if __name__ == '__main__':
    print("Starting Flask app...")
    print(f"Gemini API Key loaded: {'Yes' if GEMINI_API_KEY != 'SAMPLE' else 'No'}")
    app.run(debug=True, host='127.0.0.1', port=5000)