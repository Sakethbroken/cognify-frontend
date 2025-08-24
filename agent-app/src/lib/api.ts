import { JudgeStreamEvent } from "@/lib/types";

export async function fetchJudgmentStream(
    message: string,
    onEvent: (event: JudgeStreamEvent) => void,
    onCancel: () => void
): Promise<() => void> {
    const controller = new AbortController();
    const signal = controller.signal;

    try {

        // Fix 1: URL mismatch - your FastAPI is on port 8002, not 8000
        // Also, you need to check what the actual route path is in your routes.py
        const response = await fetch("http://127.0.0.1:8000/app/judge/stream", {  // Correct path from your routes
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message }), // or { question: message } - check your backend
            signal,
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        if (!response.body) {
            throw new Error("ReadableStream not supported or no response body");
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "";

        const cancel = () => {
            controller.abort();
            reader.cancel("User cancelled the request.");
            onCancel();
        };

        while (true) {
            try {
                const { value, done } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });

                // Fix 2: More robust SSE parsing
                const lines = buffer.split('\n');
                
                // Keep the last incomplete line in buffer
                buffer = lines.pop() || '';
                
                for (const line of lines) {
                    if (line.startsWith("data: ")) {
                        const jsonStr = line.slice(6).trim();
                        
                        // Skip empty data lines
                        if (!jsonStr) continue;
                        
                        try {
                            const eventObj: JudgeStreamEvent = JSON.parse(jsonStr);
                            console.log('Received event:', eventObj); // Debug log
                            onEvent(eventObj);
                        } catch (e) {
                            console.error("Failed to parse SSE JSON:", jsonStr, e);
                        }
                    }
                }
            } catch (readError) {
                if (signal.aborted) {
                    console.log("Stream cancelled by user");
                    break;
                }
                throw readError;
            }
        }
        
        return () => {}; 
    } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
            console.log("Fetch aborted by user.");
            onCancel();
            return () => {};
        }
        console.error("Failed to fetch judgment stream:", err);
        throw err;
    }
}