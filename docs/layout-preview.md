# Isolated layout preview
Branch-only /preview/core uses fixed synthetic fixtures, no DB query or authentication. Read-only search, pagination, patient selection and note filtering; write buttons disabled and external module links replaced by labels. Remove the preview route before merging to main. No production secrets copied. Actual authenticated Core unchanged in / on the preview branch.
