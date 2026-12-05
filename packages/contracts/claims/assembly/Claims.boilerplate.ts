import { System, Protobuf, authority } from "@koinos/sdk-as";
import { claims } from "./proto/claims";

export class Claims {
  set_publications(
    args: claims.set_publications_arguments
  ): claims.set_publications_result {
    // const address = args.address;

    // YOUR CODE HERE

    const res = new claims.set_publications_result();

    return res;
  }

  get_status(args: claims.get_status_arguments): claims.get_status_result {
    // YOUR CODE HERE

    const res = new claims.get_status_result();
    // res.version = ;
    // res.publications = ;
    // res.admin_version = ;
    // res.result_admin = ;

    return res;
  }

  set_result_admin(
    args: claims.set_result_admin_arguments
  ): claims.set_result_admin_result {
    // const address = args.address;

    // YOUR CODE HERE

    const res = new claims.set_result_admin_result();

    return res;
  }

  register_claim(
    args: claims.register_claim_arguments
  ): claims.register_claim_result {
    // const post_id = args.post_id;
    // const author = args.author;
    // const content_hash = args.content_hash;
    // const snapshot_ref = args.snapshot_ref;
    // const closes_at = args.closes_at;
    // const confirms_at = args.confirms_at;
    // const expires_at = args.expires_at;
    // const parent_id = args.parent_id;
    // const resolver = args.resolver;
    // const voting_days = args.voting_days;
    // const rules_version = args.rules_version;

    // YOUR CODE HERE

    const res = new claims.register_claim_result();

    return res;
  }

  record_answer(
    args: claims.record_answer_arguments
  ): claims.record_answer_result {
    // const post_id = args.post_id;
    // const actor = args.actor;
    // const option = args.option;

    // YOUR CODE HERE

    const res = new claims.record_answer_result();

    return res;
  }

  record_result(
    args: claims.record_result_arguments
  ): claims.record_result_result {
    // const post_id = args.post_id;
    // const actor = args.actor;
    // const outcome = args.outcome;
    // const evidence_ref = args.evidence_ref;
    // const resolution_post = args.resolution_post;

    // YOUR CODE HERE

    const res = new claims.record_result_result();

    return res;
  }

  correct_result(
    args: claims.correct_result_arguments
  ): claims.correct_result_result {
    // const post_id = args.post_id;
    // const actor = args.actor;
    // const outcome = args.outcome;
    // const evidence_ref = args.evidence_ref;
    // const resolution_post = args.resolution_post;
    // const expected_revision = args.expected_revision;
    // const expected_outcome = args.expected_outcome;

    // YOUR CODE HERE

    const res = new claims.correct_result_result();

    return res;
  }

  get_result_history(
    args: claims.get_result_history_arguments
  ): claims.get_result_history_result {
    // const post_id = args.post_id;
    // const cursor = args.cursor;
    // const limit = args.limit;

    // YOUR CODE HERE

    const res = new claims.get_result_history_result();
    // res.values = ;
    // res.next_cursor = ;
    // res.now = ;

    return res;
  }

  get_claim(args: claims.get_claim_arguments): claims.get_claim_result {
    // const post_id = args.post_id;
    // const viewer = args.viewer;

    // YOUR CODE HERE

    const res = new claims.get_claim_result();
    // res.value = ;
    // res.answer = ;
    // res.now = ;

    return res;
  }

  list_claims(args: claims.list_claims_arguments): claims.list_claims_result {
    // const cursor = args.cursor;
    // const limit = args.limit;
    // const author = args.author;
    // const parent_id = args.parent_id;
    // const viewer = args.viewer;

    // YOUR CODE HERE

    const res = new claims.list_claims_result();
    // res.values = ;
    // res.next_cursor = ;
    // res.now = ;

    return res;
  }

  list_calls(args: claims.list_calls_arguments): claims.list_calls_result {
    // const account = args.account;
    // const cursor = args.cursor;
    // const limit = args.limit;

    // YOUR CODE HERE

    const res = new claims.list_calls_result();
    // res.values = ;
    // res.next_cursor = ;
    // res.now = ;

    return res;
  }

  get_history(args: claims.get_history_arguments): claims.get_history_result {
    // const post_id = args.post_id;
    // const cursor = args.cursor;
    // const limit = args.limit;

    // YOUR CODE HERE

    const res = new claims.get_history_result();
    // res.values = ;
    // res.next_cursor = ;
    // res.now = ;

    return res;
  }

  list_participants(
    args: claims.list_participants_arguments
  ): claims.list_participants_result {
    // const post_id = args.post_id;
    // const cursor = args.cursor;
    // const limit = args.limit;

    // YOUR CODE HERE

    const res = new claims.list_participants_result();
    // res.values = ;
    // res.next_cursor = ;
    // res.now = ;

    return res;
  }
}
