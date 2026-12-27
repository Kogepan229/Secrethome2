use super::api::*;
use super::repository::*;
use super::storage::processing_media_bytes;
use super::validation::*;
use super::video::video_container_matches;
use super::worker::*;
use super::*;
use actix_web::{App, http::StatusCode, test as actix_test, web};
use futures_util::FutureExt;
use sqlx::{Pool, Postgres, Row};
use tokio::sync::Notify;

async fn insert_uploading_session(pool: &Pool<Postgres>, stored: bool) {
    sqlx::query(
        "INSERT INTO rooms (id, name, room_type, access_key)
         VALUES ('testroom', 'Test', 'image', 'test-key')",
    )
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO upload_sessions
         (id, operation, room_id, result_content_id, media_type, title,
          expected_bytes, uploaded_bytes, expires_at)
         VALUES ('testsession1', 'create', 'testroom', 'resultcontent1', 'image', 'Title',
                 1, $1, now() + interval '1 hour')",
    )
    .bind(if stored { 1_i64 } else { 0_i64 })
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO upload_parts
         (id, session_id, kind, \"index\", mime_type, expected_size, expected_sha256,
          uploaded_size, stored)
         VALUES ('testpart001', 'testsession1', 'image', 0, 'image/png', 1,
                 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', $1, $2)",
    )
    .bind(if stored { 1_i64 } else { 0_i64 })
    .bind(stored)
    .execute(pool)
    .await
    .unwrap();
}

#[test]
fn sha256_validation_rejects_path_like_and_short_values() {
    assert!(validate_hash(&"a".repeat(64)));
    assert!(!validate_hash("../../video"));
    assert!(!validate_hash(&"z".repeat(64)));
}

#[test]
fn description_is_trimmed_and_empty_becomes_null() {
    assert_eq!(
        normalize_description(&Some(" text ".into())),
        Some("text".into())
    );
    assert_eq!(normalize_description(&Some("   ".into())), None);
}

#[test]
fn video_parts_use_eight_mebibyte_chunks_and_keep_the_remainder() {
    let chunk_size = 8 * 1024 * 1024;
    let source = FileDescriptor {
        name: "video.mp4".into(),
        mime_type: "video/mp4".into(),
        size: chunk_size + 1,
        sha256: "a".repeat(64),
        part_sha256: Some(vec!["b".repeat(64), "c".repeat(64)]),
    };
    let parts = build_video_parts(UploadOperation::Update, &Some(source), &None).unwrap();
    assert_eq!(parts.len(), 2);
    assert_eq!(parts[0].expected_size, chunk_size);
    assert_eq!(parts[1].expected_size, 1);
}

#[test]
fn large_video_parts_fit_in_a_session_total() {
    let size = 5 * 1024 * 1024 * 1024 + 1;
    let source = FileDescriptor {
        name: "video.mp4".into(),
        mime_type: "video/mp4".into(),
        size,
        sha256: "a".repeat(64),
        part_sha256: Some(vec!["b".repeat(64); 641]),
    };
    let mut parts = build_video_parts(UploadOperation::Update, &Some(source), &None).unwrap();
    assert_eq!(parts.len(), 641);
    assert_eq!(parts.last().unwrap().expected_size, 1);
    assert_eq!(total_part_bytes(&parts).unwrap(), size as i64);

    parts[0].expected_size = i64::MAX as u64;
    assert_eq!(
        total_part_bytes(&parts).unwrap_err().code,
        "invalid_upload_size"
    );
}

#[test]
fn disk_estimate_includes_generated_media_even_for_existing_images() {
    let mib = 1024 * 1024;
    assert_eq!(processing_media_bytes("image", 0), 16 * mib);
    assert_eq!(processing_media_bytes("video", 0), 0);
    assert_eq!(processing_media_bytes("video", 101 * mib), 117 * mib);
}

#[test]
fn create_video_requires_both_media_files() {
    let result = build_video_parts(UploadOperation::Create, &None, &None);
    assert_eq!(result.unwrap_err().code, "missing_video_media");
}

#[test]
fn container_validation_rejects_mime_spoofing() {
    assert!(video_container_matches(
        "video/mp4",
        "mov,mp4,m4a,3gp,3g2,mj2"
    ));
    assert!(video_container_matches("video/webm", "matroska,webm"));
    assert!(!video_container_matches("video/webm", "mov,mp4"));
    assert!(!video_container_matches("video/mp4", "matroska,webm"));
}

#[test]
fn path_ids_reject_traversal_and_separators() {
    assert!(validate_path_id("validsession1").is_ok());
    assert_eq!(
        validate_path_id("../../contents").unwrap_err().code,
        "invalid_id"
    );
    assert_eq!(
        validate_path_id("part/id/value").unwrap_err().code,
        "invalid_id"
    );
}

#[test]
fn part_validation_checks_size_and_hash() {
    assert_eq!(
        validate_part_bytes(2, 3, "abc", "abc").unwrap_err().code,
        "part_size_mismatch"
    );
    assert_eq!(
        validate_part_bytes(3, 3, "abc", "def").unwrap_err().code,
        "part_hash_mismatch"
    );
    assert!(validate_part_bytes(3, 3, "abc", "abc").is_ok());
}

#[sqlx::test(migrations = "./migrations")]
async fn create_resumes_an_existing_upload_and_maps_current_client_ids(pool: Pool<Postgres>) {
    insert_uploading_session(&pool, true).await;
    sqlx::query(
        "UPDATE upload_parts SET original_name = 'first.png', client_id = 'old-first'
         WHERE id = 'testpart001'",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO upload_parts
         (id, session_id, kind, \"index\", client_id, original_name, mime_type,
          expected_size, expected_sha256)
         VALUES ('testpart002', 'testsession1', 'image', 1, 'old-second', 'second.png',
                 'image/png', 1, repeat('b', 64))",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO upload_session_images (session_id, \"index\", part_id)
         VALUES ('testsession1', 0, 'testpart001'), ('testsession1', 1, 'testpart002')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let app = actix_test::init_service(
        App::new()
            .app_data(web::Data::new(pool))
            .service(create_upload_session_handler),
    )
    .await;
    let request = actix_test::TestRequest::post()
        .uri("/file-api/upload-sessions")
        .set_json(serde_json::json!({
            "resume": true,
            "operation": "create",
            "roomId": "testroom",
            "title": " Title ",
            "tagIds": [],
            "media": {"type": "image", "manifest": [
                {"kind": "upload", "clientId": "new-first", "file": {
                    "name": "first.png", "mimeType": "image/png", "size": 1, "sha256": "a".repeat(64)
                }},
                {"kind": "upload", "clientId": "new-second", "file": {
                    "name": "second.png", "mimeType": "image/png", "size": 1, "sha256": "b".repeat(64)
                }}
            ]}
        }))
        .to_request();
    let response = actix_test::call_service(&app, request).await;
    assert_eq!(response.status(), StatusCode::OK);
    let session: serde_json::Value = actix_test::read_body_json(response).await;
    assert_eq!(session["id"], "testsession1");
    assert_eq!(session["parts"][0]["id"], "testpart001");
    assert_eq!(session["parts"][0]["clientId"], "new-first");
    assert_eq!(session["parts"][0]["stored"], true);
    assert_eq!(session["parts"][1]["id"], "testpart002");
    assert_eq!(session["parts"][1]["clientId"], "new-second");
    assert_eq!(session["parts"][1]["stored"], false);
}

#[sqlx::test(migrations = "./migrations")]
async fn finalize_rejects_missing_parts(pool: Pool<Postgres>) {
    insert_uploading_session(&pool, false).await;
    let queue_ready = Notify::new();
    let result = finalize_upload_session(&pool, &queue_ready, "testsession1".to_string()).await;
    match result {
        Err(error) => assert_eq!(error.code, "missing_parts"),
        Ok(_) => panic!("finalize unexpectedly succeeded"),
    }
    assert!(queue_ready.notified().now_or_never().is_none());
}

#[sqlx::test(migrations = "./migrations")]
async fn finalize_is_idempotent_and_persists_queue(pool: Pool<Postgres>) {
    insert_uploading_session(&pool, true).await;
    let queue_ready = web::Data::new(Notify::new());
    let app = actix_test::init_service(
        App::new()
            .app_data(web::Data::new(pool.clone()))
            .app_data(queue_ready.clone())
            .service(finalize_upload_session_handler),
    )
    .await;
    for should_notify in [true, false] {
        let request = actix_test::TestRequest::post()
            .uri("/file-api/upload-sessions/testsession1/finalize")
            .to_request();
        let response = actix_test::call_service(&app, request).await;
        assert_eq!(response.status(), StatusCode::ACCEPTED);
        assert_eq!(
            queue_ready.notified().now_or_never().is_some(),
            should_notify
        );
    }
    let state: String =
        sqlx::query_scalar("SELECT state::text FROM upload_sessions WHERE id = 'testsession1'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(state, "queued");
}

#[sqlx::test(migrations = "./migrations")]
async fn recording_the_same_part_twice_does_not_double_count(pool: Pool<Postgres>) {
    insert_uploading_session(&pool, false).await;
    let mut tx = pool.begin().await.unwrap();
    assert!(
        record_stored_part(&mut tx, "testsession1", "testpart001", 1)
            .await
            .unwrap()
    );
    assert!(
        !record_stored_part(&mut tx, "testsession1", "testpart001", 1)
            .await
            .unwrap()
    );
    tx.commit().await.unwrap();
    let uploaded_bytes: i64 =
        sqlx::query_scalar("SELECT uploaded_bytes FROM upload_sessions WHERE id = 'testsession1'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(uploaded_bytes, 1);
}

#[sqlx::test(migrations = "./migrations")]
async fn expired_session_cannot_be_finalized(pool: Pool<Postgres>) {
    insert_uploading_session(&pool, true).await;
    sqlx::query(
        "UPDATE upload_sessions SET expires_at = now() - interval '1 minute'
         WHERE id = 'testsession1'",
    )
    .execute(&pool)
    .await
    .unwrap();
    let result = finalize_upload_session(&pool, &Notify::new(), "testsession1".to_string()).await;
    match result {
        Err(error) => assert_eq!(error.code, "session_expired"),
        Ok(_) => panic!("expired session unexpectedly finalized"),
    }
    let state: String =
        sqlx::query_scalar("SELECT state::text FROM upload_sessions WHERE id = 'testsession1'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(state, "failed");
}

#[sqlx::test(migrations = "./migrations")]
async fn recovery_marks_active_sessions_interrupted(pool: Pool<Postgres>) {
    insert_uploading_session(&pool, false).await;
    mark_interrupted_sessions(&pool).await.unwrap();
    let row = sqlx::query(
        "SELECT state::text AS state, error_code, retryable
         FROM upload_sessions WHERE id = 'testsession1'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(row.get::<String, _>("state"), "failed");
    assert_eq!(
        row.get::<Option<String>, _>("error_code").as_deref(),
        Some("interrupted")
    );
    assert!(!row.get::<bool, _>("retryable"));
}

#[sqlx::test(migrations = "./migrations")]
async fn update_target_allows_only_one_active_session(pool: Pool<Postgres>) {
    sqlx::query(
        "INSERT INTO rooms (id, name, room_type, access_key)
         VALUES ('testroom', 'Test', 'video', 'test-key')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO contents (id, room_id, title, status)
         VALUES ('contenttarget1', 'testroom', 'Target', 'available')",
    )
    .execute(&pool)
    .await
    .unwrap();

    sqlx::query(
        "INSERT INTO upload_sessions
         (id, operation, room_id, target_content_id, result_content_id, media_type,
          title, expires_at)
         VALUES ('updatesession1', 'update', 'testroom', 'contenttarget1',
                 'contenttarget1', 'video', 'Update', now() + interval '1 hour')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let error = sqlx::query(
        "INSERT INTO upload_sessions
         (id, operation, room_id, target_content_id, result_content_id, media_type,
          title, expires_at)
         VALUES ('updatesession2', 'update', 'testroom', 'contenttarget1',
                 'contenttarget1', 'video', 'Update', now() + interval '1 hour')",
    )
    .execute(&pool)
    .await
    .unwrap_err();
    assert_eq!(
        error
            .as_database_error()
            .and_then(|error| error.constraint()),
        Some("upload_sessions_one_active_update_idx")
    );

    sqlx::query("UPDATE upload_sessions SET state = 'failed' WHERE id = 'updatesession1'")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO upload_sessions
         (id, operation, room_id, target_content_id, result_content_id, media_type,
          title, expires_at)
         VALUES ('updatesession2', 'update', 'testroom', 'contenttarget1',
                 'contenttarget1', 'video', 'Update', now() + interval '1 hour')",
    )
    .execute(&pool)
    .await
    .unwrap();
}

#[sqlx::test(migrations = "./migrations")]
async fn update_db_failure_rolls_back_metadata_and_tags(pool: Pool<Postgres>) {
    sqlx::query(
        "INSERT INTO rooms (id, name, room_type, access_key)
         VALUES ('testroom', 'Test', 'image', 'test-key')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO tag_groups (id, room_id, name, \"order\")
         VALUES ('testgroup', 'testroom', 'Group', 1)",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO tags (id, group_id, name) VALUES
         ('oldtag0001', 'testgroup', 'Old'), ('newtag0001', 'testgroup', 'New')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO contents (id, room_id, title, status)
         VALUES ('contenttarget1', 'testroom', 'Old title', 'available')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO content_tags_table (content_id, tag_id, \"order\")
         VALUES ('contenttarget1', 'oldtag0001', 0)",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO upload_sessions
         (id, operation, room_id, target_content_id, result_content_id, media_type,
          state, title, expires_at)
         VALUES ('updatesession1', 'update', 'testroom', 'contenttarget1',
                 'contenttarget1', 'image', 'processing', 'New title',
                 now() + interval '1 hour')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO upload_session_tags (session_id, tag_id, \"order\")
         VALUES ('updatesession1', 'newtag0001', 0)",
    )
    .execute(&pool)
    .await
    .unwrap();

    let mut tx = pool.begin().await.unwrap();
    apply_content_and_tags(
        &mut tx,
        "updatesession1",
        "update",
        "contenttarget1",
        "testroom",
        "New title",
        &None,
    )
    .await
    .unwrap();
    let failure = sqlx::query(
        "INSERT INTO contents (id, room_id, title, status)
         VALUES ('contenttarget1', 'testroom', 'Duplicate', 'available')",
    )
    .execute(&mut *tx)
    .await;
    assert!(failure.is_err());
    tx.rollback().await.unwrap();

    let title: String =
        sqlx::query_scalar("SELECT title FROM contents WHERE id = 'contenttarget1'")
            .fetch_one(&pool)
            .await
            .unwrap();
    let tags = sqlx::query_scalar::<_, String>(
        "SELECT tag_id FROM content_tags_table WHERE content_id = 'contenttarget1'",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(title, "Old title");
    assert_eq!(tags, vec!["oldtag0001"]);
}

#[sqlx::test(migrations = "./migrations")]
async fn create_db_failure_does_not_leave_content(pool: Pool<Postgres>) {
    sqlx::query(
        "INSERT INTO rooms (id, name, room_type, access_key)
         VALUES ('testroom', 'Test', 'video', 'test-key')",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO upload_sessions
         (id, operation, room_id, result_content_id, media_type, state, title, expires_at)
         VALUES ('createsession1', 'create', 'testroom', 'newcontent001', 'video',
                 'processing', 'New', now() + interval '1 hour')",
    )
    .execute(&pool)
    .await
    .unwrap();

    let mut tx = pool.begin().await.unwrap();
    apply_content_and_tags(
        &mut tx,
        "createsession1",
        "create",
        "newcontent001",
        "testroom",
        "New",
        &None,
    )
    .await
    .unwrap();
    let failure = sqlx::query(
        "INSERT INTO contents (id, room_id, title, status)
         VALUES ('newcontent001', 'testroom', 'Duplicate', 'available')",
    )
    .execute(&mut *tx)
    .await;
    assert!(failure.is_err());
    tx.rollback().await.unwrap();

    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM contents WHERE id = 'newcontent001'")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(count, 0);
}

async fn insert_referenced_inputs(pool: &Pool<Postgres>) {
    insert_uploading_session(pool, true).await;
    sqlx::raw_sql(
        "INSERT INTO media_assets (id, kind, original_name, mime_type, byte_size, sha256, storage_key)
         VALUES ('oldimage', 'image', 'test.png', 'image/png', 1, 'hash', 'images/test/source.png');
         INSERT INTO upload_session_images (session_id, index, existing_asset_id)
         VALUES ('testsession1', 0, 'oldimage');
         INSERT INTO tag_groups (id, room_id, name) VALUES ('testgroup', 'testroom', 'Group');
         INSERT INTO tags (id, group_id, name) VALUES ('testtag', 'testgroup', 'Tag');
         INSERT INTO upload_session_tags (session_id, tag_id, \"order\")
         VALUES ('testsession1', 'testtag', 0);",
    ).execute(pool).await.unwrap();
}

async fn assert_inputs_released(pool: &Pool<Postgres>) {
    // These are the deletes that failed while historical sessions held foreign keys.
    sqlx::query("DELETE FROM media_assets WHERE id = 'oldimage'")
        .execute(pool)
        .await
        .unwrap();
    sqlx::query("DELETE FROM tags WHERE id = 'testtag'")
        .execute(pool)
        .await
        .unwrap();
    let remaining: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM upload_parts WHERE session_id = 'testsession1'")
            .fetch_one(pool)
            .await
            .unwrap();
    assert_eq!(remaining, 0);
    let summaries: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM upload_sessions WHERE id = 'testsession1'")
            .fetch_one(pool)
            .await
            .unwrap();
    assert_eq!(summaries, 1);
}

#[sqlx::test(migrations = "./migrations")]
async fn completed_history_does_not_block_later_image_or_tag_deletion(pool: Pool<Postgres>) {
    insert_referenced_inputs(&pool).await;
    let mut tx = pool.begin().await.unwrap();
    complete_session(&mut tx, "testsession1").await.unwrap();
    tx.commit().await.unwrap();
    assert_inputs_released(&pool).await;
}

#[sqlx::test(migrations = "./migrations")]
async fn old_terminal_history_is_cleaned_without_discarding_retryable_inputs(pool: Pool<Postgres>) {
    insert_referenced_inputs(&pool).await;
    mark_failed(&pool, "testsession1", "ffmpeg_failed", "Test", true)
        .await
        .unwrap();
    clear_finished_session_inputs(&pool).await.unwrap();
    let parts: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM upload_parts WHERE session_id = 'testsession1'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(parts, 1);
    sqlx::query("UPDATE upload_sessions SET state = 'completed', retryable = false WHERE id = 'testsession1'")
        .execute(&pool).await.unwrap();
    clear_finished_session_inputs(&pool).await.unwrap();
    assert_inputs_released(&pool).await;
}

#[sqlx::test(migrations = "./migrations")]
async fn permanent_failure_releases_inputs(pool: Pool<Postgres>) {
    insert_referenced_inputs(&pool).await;
    mark_failed(&pool, "testsession1", "invalid_image", "Test", false)
        .await
        .unwrap();
    assert_inputs_released(&pool).await;
}

#[sqlx::test(migrations = "./migrations")]
async fn cancellation_is_idempotent_and_releases_update_lock(pool: Pool<Postgres>) {
    insert_referenced_inputs(&pool).await;
    sqlx::raw_sql(
        "INSERT INTO contents (id, room_id, title, status) VALUES ('target', 'testroom', 'Target', 'available');
         UPDATE upload_sessions SET operation = 'update', target_content_id = 'target', result_content_id = 'target'
         WHERE id = 'testsession1';",
    ).execute(&pool).await.unwrap();
    cancel_upload_session(&pool, "testsession1").await.unwrap();
    cancel_upload_session(&pool, "testsession1").await.unwrap();
    sqlx::query(
        "INSERT INTO upload_sessions (id, operation, room_id, target_content_id, result_content_id, media_type, title, expires_at)
         VALUES ('nextsession1', 'update', 'testroom', 'target', 'target', 'image', 'Next', now() + interval '1 hour')",
    ).execute(&pool).await.unwrap();
    assert_inputs_released(&pool).await;
}
