use axum::{extract::{ws::{Message, WebSocket, WebSocketUpgrade}, Query, State}, response::Html, routing::get, Router};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::{Arc, Mutex}};
use tokio::sync::mpsc;

struct User { tx: mpsc::UnboundedSender<String>, name: String, state: Value }
#[derive(Default)]
struct Hub { next: u64, users: HashMap<u64, User>, history: Vec<Value> }
type App = Arc<Mutex<Hub>>;

impl Hub {
    fn broadcast(&self, v: Value) {
        let s = v.to_string();
        for u in self.users.values() { let _ = u.tx.send(s.clone()); }
    }
    fn send_users(&self) {
        let list: Vec<Value> = self.users.iter()
            .map(|(id, u)| json!({"id": id, "name": u.name, "state": u.state})).collect();
        self.broadcast(json!({"t": "users", "users": list}));
    }
}

#[tokio::main]
async fn main() {
    let app = Router::new()
        .route("/", get(|| async { Html(include_str!("index.html")) }))
        .route("/ws", get(upgrade))
        .with_state(App::default());
    let port = std::env::var("PORT").unwrap_or_else(|_| "3000".into());
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.expect("porta ocupada");
    println!("Gulocord em http://localhost:{port}");
    axum::serve(listener, app).await.expect("erro no servidor");
}

async fn upgrade(ws: WebSocketUpgrade, Query(q): Query<HashMap<String, String>>, State(app): State<App>) -> axum::response::Response {
    let name: String = q.get("name").map(|n| n.trim().chars().take(24).collect()).unwrap_or_default();
    ws.max_message_size(64 * 1024).on_upgrade(move |s| client(s, app, name))
}

async fn client(socket: WebSocket, app: App, name: String) {
    let (mut sink, mut stream) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    tokio::spawn(async move {
        while let Some(m) = rx.recv().await {
            if sink.send(Message::Text(m)).await.is_err() { break; }
        }
    });
    let name = if name.is_empty() { "Anônimo".to_string() } else { name };
    let id = {
        let mut h = app.lock().unwrap();
        h.next += 1;
        let id = h.next;
        let _ = tx.send(json!({"t": "welcome", "id": id, "history": h.history}).to_string());
        h.users.insert(id, User { tx, name: name.clone(), state: json!({}) });
        h.send_users();
        id
    };
    while let Some(Ok(msg)) = stream.next().await {
        let Message::Text(text) = msg else { continue };
        let Ok(m) = serde_json::from_str::<Value>(&text) else { continue };
        let mut h = app.lock().unwrap();
        match m["t"].as_str() {
            Some("chat") => {
                let body: String = m["text"].as_str().unwrap_or("").chars().take(2000).collect();
                if body.trim().is_empty() { continue; }
                let out = json!({"t": "chat", "name": name, "text": body});
                h.history.push(out.clone());
                if h.history.len() > 100 { h.history.remove(0); }
                h.broadcast(out);
            }
            Some("state") => {
                if let Some(u) = h.users.get_mut(&id) {
                    u.state = json!({"voice": m["voice"] == true, "muted": m["muted"] == true, "screen": m["screen"] == true});
                }
                h.send_users();
            }
            Some("signal") => {
                if let Some(u) = m["to"].as_u64().and_then(|to| h.users.get(&to)) {
                    let _ = u.tx.send(json!({"t": "signal", "from": id, "data": m["data"]}).to_string());
                }
            }
            _ => {}
        }
    }
    let mut h = app.lock().unwrap();
    h.users.remove(&id);
    h.send_users();
}
