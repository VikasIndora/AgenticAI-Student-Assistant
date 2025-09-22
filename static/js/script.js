// Add showAlert function first
function showAlert(message, type = 'info') {
    const existingAlerts = document.querySelectorAll('.alert:not(.permanent)');
    existingAlerts.forEach(alert => alert.remove());

    const alertDiv = document.createElement('div');
    alertDiv.className = `alert ${type}`;
    alertDiv.style.cssText = `
        position: fixed; top: 20px; right: 20px; z-index: 9999; max-width: 400px;
        padding: 12px 15px; border-radius: 8px; margin-bottom: 15px; font-size: 0.95rem;
        border-left: 4px solid; animation: slideIn 0.3s ease-out;
    `;
    
    switch(type) {
        case 'success':
            alertDiv.style.background = '#10B98120'; alertDiv.style.color = '#A7F3D0'; alertDiv.style.borderColor = '#34D399'; break;
        case 'warning':
            alertDiv.style.background = '#F59E0B20'; alertDiv.style.color = '#FCD34D'; alertDiv.style.borderColor = '#FBBF24'; break;
        case 'danger': case 'error':
            alertDiv.style.background = '#EF444420'; alertDiv.style.color = '#FCA5A5'; alertDiv.style.borderColor = '#F87171'; break;
        default:
            alertDiv.style.background = '#3B82F620'; alertDiv.style.color = '#93C5FD'; alertDiv.style.borderColor = '#60A5FA';
    }

    alertDiv.innerHTML = `${message}<button onclick="this.parentElement.remove()" style="float: right; background: none; border: none; color: inherit; font-size: 16px; cursor: pointer; margin-left: 10px;">&times;</button>`;
    
    if (!document.querySelector('#alert-animations')) {
        const style = document.createElement('style');
        style.id = 'alert-animations';
        style.textContent = `@keyframes slideIn { from { transform: translateX(100%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }`;
        document.head.appendChild(style);
    }

    document.body.appendChild(alertDiv);
    setTimeout(() => { if (alertDiv?.parentElement) { alertDiv.style.animation = 'slideIn 0.3s ease-out reverse'; setTimeout(() => alertDiv.remove(), 300); } }, 5000);
}

document.addEventListener("DOMContentLoaded", function () {
    // --- Globals ---
    let studentData = [];
    let currentStudent = null;
    let currentTasks = [];
    let isPolicyUploaded = false;

    // --- DOM Elements ---
    const tabs = document.querySelectorAll(".tab");
    const tabContents = document.querySelectorAll(".tab-content");
    const csvFileInput = document.getElementById("csvFileInput");
    const policyFileInput = document.getElementById("policyFileInput");
    const policyUploadZone = document.getElementById("policy-upload-zone");
    const studentSelect = document.getElementById("studentSelect");
    const askPolicyBtn = document.getElementById("askPolicyBtn");
    const policyQueryInput = document.getElementById("policyQuery");
    const taskForm = document.getElementById("task-form");
    const autoTaskBtn = document.getElementById("autoTaskBtn");
    const generateScheduleBtn = document.getElementById("generateScheduleBtn");
    const emailForm = document.getElementById("email-form");
    const syncCalendarBtn = document.getElementById("syncCalendarBtn");
    const generateFormBtn = document.getElementById("generateFormBtn");
    const spinner = document.getElementById("spinner");

    // --- Event Listeners ---
    tabs.forEach((tab) => {
        tab.addEventListener("click", () => {
            tabs.forEach((item) => item.classList.remove("active"));
            tab.classList.add("active");
            const target = document.getElementById(tab.dataset.tab);
            tabContents.forEach((content) => content.classList.add("hidden"));
            target.classList.remove("hidden");
        });
    });

    if (csvFileInput) csvFileInput.addEventListener("change", handleCSVUpload);
    if (studentSelect) studentSelect.addEventListener("change", loadStudentProfile);
    if (policyUploadZone) policyUploadZone.addEventListener("click", () => policyFileInput?.click());
    if (policyFileInput) policyFileInput.addEventListener("change", handlePolicyUpload);
    if (askPolicyBtn) askPolicyBtn.addEventListener("click", askPolicyQuestion);
    if (policyQueryInput) policyQueryInput.addEventListener("keypress", (e) => {
        if (e.key === "Enter") askPolicyQuestion();
    });
    if (taskForm) taskForm.addEventListener("submit", handleAddTask);
    if (autoTaskBtn) autoTaskBtn.addEventListener("click", autoPopulateTasks);
    if (generateScheduleBtn) generateScheduleBtn.addEventListener("click", generateSchedule);
    if (emailForm) emailForm.addEventListener("submit", sendEmail);
    if (syncCalendarBtn) syncCalendarBtn.addEventListener("click", syncCalendar);
    if (generateFormBtn) generateFormBtn.addEventListener("click", generateForm);

    // --- Functions ---
    function showSpinner() { if (spinner) spinner.classList.remove("hidden"); }
    function hideSpinner() { if (spinner) spinner.classList.add("hidden"); }

    // Dashboard Logic
    function handleCSVUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        if (typeof Papa === 'undefined') {
            showAlert('PapaParse library not loaded. Please check your internet connection.', 'error');
            return;
        }

        Papa.parse(file, {
            header: true,
            dynamicTyping: true,
            skipEmptyLines: true,
            complete: (results) => {
                studentData = results.data;
                const uploadSection = document.getElementById("data-upload-section");
                const mainDashboard = document.getElementById("main-dashboard");
                if (uploadSection) uploadSection.classList.add("hidden");
                if (mainDashboard) mainDashboard.classList.remove("hidden");
                populateStudentSelector();
                showAlert(`Successfully loaded ${studentData.length} student records!`, "success");
            },
            error: (error) => showAlert(`Error parsing CSV: ${error.message}`, "error"),
        });
    }

    function populateStudentSelector() {
        if (!studentSelect) return;
        studentSelect.innerHTML = '<option value="">Select a student...</option>';
        studentData.forEach((student, index) => {
            const option = document.createElement("option");
            option.value = index;
            option.textContent = `Student ${student.Student_ID} - ${student.Department}`;
            studentSelect.appendChild(option);
        });
    }

    function loadStudentProfile() {
        const selectedIndex = studentSelect?.value;
        if (selectedIndex === "" || selectedIndex === undefined) {
            clearProfile();
            return;
        }
        currentStudent = studentData[selectedIndex];
        updateProfileDisplay(currentStudent);
        generateAIInsights(currentStudent);
    }

    function updateProfileDisplay(student) {
        const finalScore = document.getElementById("finalScore");
        const finalGrade = document.getElementById("finalGrade");
        const studyHours = document.getElementById("studyHours");
        const attendanceRate = document.getElementById("attendanceRate");
        const profileInfo = document.getElementById("profileInfo");

        if (finalScore) finalScore.textContent = student.Final_Score?.toFixed(2) || "--";
        if (finalGrade) finalGrade.textContent = student.Grade || "--";
        if (studyHours) studyHours.textContent = student.Study_Hours_per_Week?.toFixed(1) || "--";
        if (attendanceRate) attendanceRate.textContent = `${student["Attendance (%)"]?.toFixed(1)}%` || "--";

        if (profileInfo) {
            profileInfo.innerHTML = `
                <p><strong>Name:</strong> ${student.First_Name} ${student.Last_Name}</p>
                <p><strong>Age:</strong> ${student.Age}</p>
                <p><strong>Department:</strong> ${student.Department}</p>
                <p><strong>Parent Education:</strong> ${student.Parent_Education_Level}</p>
                <p><strong>Family Income:</strong> ${student.Family_Income_Level}</p>
            `;
        }
    }

    function generateAIInsights(student) {
        const insightsDiv = document.getElementById("aiInsights");
        if (!insightsDiv) return;

        let insightsHTML = "<h4>🤖 AI-Generated Insights</h4>";
        const recommendations = [];

        if (student.Study_Hours_per_Week < 10)
            recommendations.push("Consider increasing weekly study time for better outcomes.");
        if (student["Attendance (%)"] < 80)
            recommendations.push("Low attendance is a risk factor. Try to attend more classes.");
        if (student["Stress_Level (1-10)"] > 7)
            recommendations.push(`High stress level (${student["Stress_Level (1-10)"]}/10). Consider wellness activities.`);
        if (student.Sleep_Hours_per_Night < 6)
            recommendations.push(`Sleeping only ${student.Sleep_Hours_per_Night} hours can impact performance.`);
        if (student.Final_Score < 60)
            recommendations.push("At risk of failing. Let's create a solid plan to improve your score.");

        if (recommendations.length > 0) {
            insightsHTML += recommendations
                .map(rec => `<div class="alert info" style="margin-bottom: 5px;">${rec}</div>`)
                .join("");
        } else {
            insightsHTML += '<div class="alert success">Great job! Your study habits are strong!</div>';
        }
        insightsDiv.innerHTML = insightsHTML;
    }

    function clearProfile() {
        ["finalScore", "finalGrade", "studyHours", "attendanceRate"].forEach(id => {
            const element = document.getElementById(id);
            if (element) element.textContent = "--";
        });
        const profileInfo = document.getElementById("profileInfo");
        const aiInsights = document.getElementById("aiInsights");
        if (profileInfo) profileInfo.innerHTML = "";
        if (aiInsights) aiInsights.innerHTML = '<div class="alert info">Select a student to view personalized insights.</div>';
    }

    // Policy Agent Logic
    async function handlePolicyUpload() {
        const file = policyFileInput?.files[0];
        if (!file) return;

        const fileNameElement = document.getElementById("policy-file-name");
        if (fileNameElement) fileNameElement.textContent = file.name;
        
        const formData = new FormData();
        formData.append("policyFile", file);
        showSpinner();

        try {
            const response = await fetch("/upload_policy", {
                method: "POST",
                body: formData,
            });
            const result = await response.json();
            if (response.ok) {
                showAlert(`Successfully uploaded and processed ${result.filename}. You can now ask questions.`, "success");
                isPolicyUploaded = true;
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            showAlert(`Error: ${error.message}`, "error");
            isPolicyUploaded = false;
        } finally {
            hideSpinner();
        }
    }

    async function askPolicyQuestion() {
        const query = policyQueryInput?.value.trim();
        if (!query) return;
        if (!isPolicyUploaded) {
            showAlert("Please upload a policy PDF before asking a question.", "warning");
            return;
        }

        addChatMessage("user", query);
        if (policyQueryInput) policyQueryInput.value = "";
        showSpinner();

        try {
            const response = await fetch("/ask_policy", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ query: query }),
            });
            const result = await response.json();
            if (response.ok) {
                addChatMessage("ai", result.answer);
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            showAlert(`Error querying AI: ${error.message}`, "error");
            addChatMessage("ai", "Sorry, I encountered an error. Please try again.");
        } finally {
            hideSpinner();
        }
    }

    function addChatMessage(role, text) {
        const container = document.getElementById("policyChatContainer");
        if (!container) return;
        
        const msgDiv = document.createElement("div");
        msgDiv.className = `chat-message ${role}`;
        msgDiv.textContent = text;
        container.appendChild(msgDiv);
        container.scrollTop = container.scrollHeight;
    }

    // Smart Planner Logic
    function handleAddTask(e) {
        e.preventDefault();
        const nameInput = document.getElementById("assignmentName");
        const dueDateInput = document.getElementById("dueDate");
        const priorityInput = document.getElementById("priority");
        
        if (!nameInput || !dueDateInput || !priorityInput) return;
        
        const name = nameInput.value.trim();
        const dueDate = dueDateInput.value;
        const priority = priorityInput.value;
        
        if (!name || !dueDate) return;
        
        currentTasks.push({ id: Date.now(), name, dueDate, priority });
        updateTasksList();
        taskForm?.reset();
    }

    function updateTasksList() {
        const taskListDiv = document.getElementById("taskList");
        if (!taskListDiv) return;
        
        if (currentTasks.length === 0) {
            taskListDiv.innerHTML = `<p>No tasks yet.</p>`;
            return;
        }
        taskListDiv.innerHTML = currentTasks
            .map(task => `
                <div class="task-item ${task.priority}-priority">
                    <span><strong>${task.name}</strong> (Due: ${task.dueDate})</span>
                    <button class="btn-delete" onclick="window.removeTask(${task.id})"><i class="fa-solid fa-trash-can"></i></button>
                </div>
            `)
            .join("");
    }

    // Make removeTask globally accessible
    window.removeTask = (taskId) => {
        currentTasks = currentTasks.filter((task) => task.id !== taskId);
        updateTasksList();
    };

    async function autoPopulateTasks() {
        if (!isPolicyUploaded) {
            showAlert("Please upload a syllabus in the Policy Agent tab first.", "warning");
            return;
        }
        showSpinner();
        try {
            const response = await fetch("/extract_tasks");
            const result = await response.json();
            if (response.ok) {
                if (result.tasks.length === 0) {
                    showAlert("No specific deadlines found in the document.", "info");
                } else {
                    result.tasks.forEach((task) => {
                        currentTasks.push({
                            id: Date.now() + Math.random(),
                            name: task.name,
                            dueDate: task.dueDate,
                            priority: "medium",
                        });
                    });
                    updateTasksList();
                    showAlert(`Added ${result.tasks.length} tasks from the syllabus!`, "success");
                }
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            showAlert(`Error extracting tasks: ${error.message}`, "error");
        } finally {
            hideSpinner();
        }
    }

    function generateSchedule() {
        if (currentTasks.length === 0) {
            showAlert("Add some tasks before generating a schedule.", "warning");
            return;
        }
        
        const scheduleGrid = document.getElementById("scheduleGrid");
        if (!scheduleGrid) return;
        
        scheduleGrid.innerHTML = "";
        const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
        let tasksToSchedule = [...currentTasks].sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
        
        days.forEach((day) => {
            const dayDiv = document.createElement("div");
            dayDiv.className = "schedule-day";
            dayDiv.innerHTML = `<h4>${day}</h4>`;
            
            const taskForToday = tasksToSchedule.shift();
            if (taskForToday) {
                dayDiv.innerHTML += `<div class="task-item ${taskForToday.priority}-priority">${taskForToday.name}</div>`;
            } else {
                dayDiv.innerHTML += `<p>Free day</p>`;
            }
            scheduleGrid.appendChild(dayDiv);
        });
        showAlert("Smart schedule generated!", "success");
    }

    // Action Center Logic
    async function sendEmail(e) {
        e.preventDefault();
        const toInput = document.getElementById("emailTo");
        const subjectInput = document.getElementById("emailSubject");
        const bodyInput = document.getElementById("emailBody");
        
        if (!toInput || !subjectInput || !bodyInput) return;
        
        const to = toInput.value;
        const subject = subjectInput.value;
        const body = bodyInput.value;
        
        showSpinner();
        try {
            const response = await fetch("/send_email", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ to, subject, body }),
            });
            const result = await response.json();
            if (response.ok) {
                showAlert(`Email sent successfully! (ID: ${result.messageId})`, "success");
                emailForm?.reset();
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            showAlert(`Error sending email: ${error.message}`, "error");
        } finally {
            hideSpinner();
        }
    }

    async function syncCalendar() {
        if (currentTasks.length === 0) {
            showAlert("Please add tasks to the planner before syncing.", "warning");
            return;
        }
        showSpinner();
        try {
            const response = await fetch("/sync_calendar", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ tasks: currentTasks }),
            });
            const result = await response.json();
            if (response.ok) {
                showAlert(`Successfully created ${result.events_created} events in your Google Calendar!`, "success");
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            showAlert(`Error syncing calendar: ${error.message}`, "error");
        } finally {
            hideSpinner();
        }
    }

    function generateForm() {
        const formTypeInput = document.getElementById("formType");
        const formOutput = document.getElementById("form-output");
        const textArea = document.getElementById("form-text-area");
        
        if (!formTypeInput || !formOutput || !textArea) return;
        
        const formType = formTypeInput.value;
        let text = "";

        const studentName = currentStudent ? `${currentStudent.First_Name} ${currentStudent.Last_Name}` : "[Your Name]";
        const studentId = currentStudent ? currentStudent.Student_ID : "[Your Student ID]";

        if (formType === "extension") {
            text = `Subject: Request for Assignment Extension\n\nDear Professor [Professor's Name],\n\nI am writing to respectfully request a brief extension for the upcoming assignment, [Assignment Name], which is currently due on [Original Due Date].\n\n[State your reason briefly and professionally].\n\nI would be very grateful if an extension until [Proposed New Date] could be considered. Thank you for your understanding.\n\nBest regards,\n${studentName}\n${studentId}`;
        } else {
            text = `Subject: Notification of Absence\n\nDear Professor [Professor's Name],\n\nThis email is to inform you that I will be unable to attend your [Course Name] class on [Date of Absence] due to [Reason for absence, e.g., a medical appointment].\n\nI will get the notes from a classmate and ensure I am caught up with the material. Thank you for your understanding.\n\nSincerely,\n${studentName}\n${studentId}`;
        }

        textArea.value = text;
        formOutput.classList.remove("hidden");
        showAlert("Form text generated!", "success");
    }
});